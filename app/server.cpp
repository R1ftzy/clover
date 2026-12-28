#include "server.hpp"

#include <httplib.h>

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <map>
#include <stdexcept>
#include <utility>

#include "config_json.hpp"

using nlohmann::json;
using namespace civ;

namespace {
constexpr int kMaxSpeed = 7200;

json stockJson(const Account& a) {
    json s = json::object();
    for (int r = 0; r < kResources; ++r) s[kResourceNames[r]] = toUnits(a.stock[r]);
    return s;
}
json partyJson(const Party& p) {
    static const char* kinds[] = {"nature", "citizen", "site", "store", "home", "bank"};
    return {{"kind", kinds[static_cast<int>(p.kind)]}, {"id", p.id}};
}
json traitsJson(const Personality& p) {
    return {{"ambition", p.ambition}, {"risk tolerance", p.risk}, {"altruism", p.altruism}, {"aggression", p.aggression},
            {"sociability", p.sociability}, {"patience", p.patience}, {"trust", p.trust}};
}

json briefJson(const World& w, const Citizen& c) {
    return {{"id", c.id}, {"name", c.name}, {"alive", c.alive},
            {"age", c.alive ? w.age(c) : (c.deathDay - c.birthDay) / kYear}, {"sex", c.sex == Sex::Female ? "female" : "male"},
            {"occupation", c.site >= 0 ? json(kJobNames[w.sites[c.site].job()]) : json()},
            {"money", toCoins(c.account.money)}, {"happiness", c.happiness}, {"health", c.health}, {"goal", name(c.goal)}};
}
}  // namespace

Runner::Runner(ExperimentConfig c) : config_(std::move(c)), sim_(std::make_unique<Simulation>(config_)) {
    thread_ = std::thread([this] { loop(); });
}

Runner::~Runner() {
    {
        std::lock_guard lock(mutex_);
        quit_ = true;
    }
    wake_.notify_all();
    thread_.join();
}

void Runner::loop() {
    using clock = std::chrono::steady_clock;
    auto last = clock::now();
    double due = 0;
    std::unique_lock lock(mutex_);
    while (!quit_) {
        if (!playing_) {
            wake_.wait(lock, [this] { return playing_ || quit_; });
            last = clock::now();
            due = 0;
            continue;
        }
        const auto now = clock::now();
        due = std::min(due + std::chrono::duration<double>(now - last).count() * speed_, speed_ * 0.25 + 1);
        last = now;
        // At most 10 ms of work per lock, so requests get their turn.
        while (due >= 1 && playing_ && clock::now() - now < std::chrono::milliseconds(10)) {
            sim_->step();
            due -= 1;
            if (sim_->day() >= config_.days) playing_ = false;
        }
        lock.unlock();
        std::this_thread::sleep_for(std::chrono::milliseconds(due >= 1 ? 1 : 10));
        lock.lock();
    }
}

const World& Runner::at(int world) const {
    if (world < 0 || world >= static_cast<int>(sim_->worlds.size())) throw std::out_of_range("no such world");
    return sim_->worlds[world];
}

json Runner::stateLocked() const {
    json worlds = json::array();
    for (const World& w : sim_->worlds) {
        json sites = json::array();
        for (const Site& s : w.sites)
            if (!s.gone()) sites.push_back({{"id", s.id}, {"cell", s.cell}, {"building", s.building}, {"progress", s.progress}, {"condition", s.condition}, {"debt", toCoins(s.debt)}, {"output", kResourceNames[s.output]}, {"workers", s.workers.size()}, {"capacity", s.capacity},
                             {"owner", s.owner}, {"open", s.open}, {"stock", toUnits(s.account.stock[s.output])},
                             {"price", toCoins(s.price)}, {"wage", toCoins(s.wage)},
                             {"deposit", s.deposit < 0 ? json() : json(toUnits(s.deposit))}});
        std::vector<int> people(w.cells.size(), 0);
        for (int id : w.living) ++people[w.citizens[id].home];
        json homes = json::array();
        for (size_t i = 0; i < people.size(); ++i)
            if (people[i]) homes.push_back({i, people[i]});
        // For the 3D view: each home, people without a home, and who travels where to work.
        json houses = json::array(), camps = json::array(), commutes = json::array();
        const std::vector<int> residents = w.residents();
        for (const Home& h : w.homes) houses.push_back({h.id, h.cell, residents[h.id]});
        std::map<int, int> outside;
        std::map<std::pair<int, int>, int> travel;
        for (int id : w.living) {
            const Citizen& c = w.citizens[id];
            if (c.dwelling < 0) ++outside[c.home];
            if (c.site >= 0) ++travel[{c.home, c.site}];
        }
        for (const auto& [cell, n] : outside) camps.push_back({cell, n});
        for (const auto& [way, n] : travel) commutes.push_back({way.first, way.second, n});
        worlds.push_back({{"name", w.rules.name}, {"market", w.rules.allocation == Allocation::Market}, {"population", w.living.size()},
                          {"latest", w.history.empty() ? json() : rowToJson(w.history.back())},
                          {"store", stockJson(w.store)}, {"sites", sites}, {"homes", homes},
                          {"houses", houses}, {"camps", camps}, {"commutes", commutes}, {"audit", w.audit()}});
    }
    return {{"day", sim_->day()}, {"endDay", config_.days}, {"playing", playing_}, {"speed", speed_},
            {"seed", config_.seed}, {"seedText", std::to_string(config_.seed)},
            {"population", config_.params.population}, {"worlds", worlds}};
}

json Runner::state() {
    std::lock_guard lock(mutex_);
    return stateLocked();
}

json Runner::map(int world) {
    std::lock_guard lock(mutex_);
    const World& w = at(world);
    static const char* names[] = {"water", "plain", "forest", "hill"};
    json cells = json::array();
    for (const Cell& c : w.cells) cells.push_back(static_cast<int>(c.terrain) + (c.residential ? 4 : 0));
    return {{"width", w.width}, {"height", w.height}, {"terrain", names}, {"cells", cells}};
}

json Runner::history(int world, int since) {
    std::lock_guard lock(mutex_);
    json rows = json::array();
    for (const MetricRow& r : at(world).history)
        if (r.day > since) rows.push_back(rowToJson(r));
    return rows;
}

json Runner::citizens(int world, const std::string& query, int limit) {
    auto lower = [](std::string s) {
        for (char& ch : s)
            if (ch >= 'A' && ch <= 'Z') ch = static_cast<char>(ch + 32);
        return s;
    };
    std::lock_guard lock(mutex_);
    const World& w = at(world);
    const std::string q = lower(query);
    json out = json::array();
    for (const Citizen& c : w.citizens) {
        if (static_cast<int>(out.size()) >= limit) break;
        if (q.empty() ? !c.alive : lower(c.name).find(q) == std::string::npos && std::to_string(c.id) != q) continue;
        out.push_back(briefJson(w, c));
    }
    return out;
}

json Runner::citizen(int world, int id) {
    std::lock_guard lock(mutex_);
    const World& w = at(world);
    if (id < 0 || id >= static_cast<int>(w.citizens.size())) throw std::out_of_range("no such citizen");
    const Citizen& c = w.citizens[id];
    auto person = [&](int p) { return p < 0 ? json() : json{{"id", p}, {"name", w.citizens[p].name}, {"alive", w.citizens[p].alive}}; };
    auto people = [&](const std::vector<int>& v) {
        json out = json::array();
        for (int p : v) out.push_back(person(p));
        return out;
    };
    json events = json::array(), owned = json::array();
    for (auto e = c.history.rbegin(); e != c.history.rend(); ++e) events.push_back({{"day", e->day}, {"text", e->text}});
    json memories = json::array(), decisions = json::array();
    for (int m = 0; m < kMemories; ++m)
        if (c.memory[m] >= 0.01) memories.push_back({{"kind", name(static_cast<Memory>(m))}, {"strength", c.memory[m]}, {"lastDay", c.memoryDay[m]}});
    for (auto d = c.decisions.rbegin(); d != c.decisions.rend(); ++d)
        decisions.push_back({{"day", d->day}, {"goal", name(d->goal)}, {"why", d->why}, {"score", d->score}, {"other", name(d->other)}, {"otherScore", d->otherScore}});
    json homes = json::array();
    for (const Home& h : w.homes)
        if (h.owner == id) homes.push_back({{"id", h.id}, {"rent", toCoins(h.rent)}, {"debt", toCoins(h.debt)}});
    for (const Site& s : w.sites)
        if (s.owner == id) owned.push_back({{"id", s.id}, {"output", kResourceNames[s.output]}, {"open", s.open}});
    json out = briefJson(w, c);
    out.update({{"cause", c.alive ? json() : json(name(c.cause))}, {"education", c.education}, {"experienceDays", c.experienceDays},
                {"stock", stockJson(c.account)}, {"nutrition", c.nutrition}, {"hydration", c.hydration}, {"comfort", c.comfort},
                {"motivation", c.motivation}, {"stress", c.stress}, {"mother", person(c.mother)}, {"father", person(c.father)},
                {"spouse", person(c.spouse)}, {"children", people(c.children)}, {"friends", people(c.friends)},
                {"site", c.site < 0 ? json() : json(c.site)}, {"businesses", owned}, {"ownedHomes", homes}, {"savings", toCoins(c.deposit)}, {"space", c.space},
                {"dwelling", c.dwelling < 0 ? json() : json(c.dwelling)}, {"events", events},
                {"traits", traitsJson(c.traits)}, {"mind", traitsJson(c.mind)}, {"memories", memories}, {"decisions", decisions}});
    return out;
}

json Runner::journal(int world, int limit) {
    std::lock_guard lock(mutex_);
    const World& w = at(world);
    json out = json::array();
    for (auto t = w.journal.rbegin(); t != w.journal.rend() && static_cast<int>(out.size()) < limit; ++t)
        out.push_back({{"day", t->day}, {"kind", t->kind}, {"from", partyJson(t->from)}, {"to", partyJson(t->to)},
                       {"resource", t->resource < 0 ? json() : json(kResourceNames[t->resource])}, {"quantity", toUnits(t->qty)},
                       {"money", toCoins(t->money)}});
    return out;
}

json Runner::control(const json& command) {
    if (!command.is_object()) throw std::invalid_argument("the command must be an object");
    const std::string action = command.value("action", "");
    std::lock_guard lock(mutex_);
    if (action == "play") playing_ = sim_->day() < config_.days;
    else if (action == "pause") playing_ = false;
    else if (action == "speed") speed_ = std::clamp(command.value("speed", speed_), 1, kMaxSpeed);
    else if (action == "step") {
        playing_ = false;
        const int days = std::clamp(command.value("days", 1), 1, kYear);
        for (int i = 0; i < days && sim_->day() < config_.days; ++i) sim_->step();
    } else if (action == "reset") {
        ExperimentConfig c = config_;
        applyResetOptions(c, command);
        auto fresh = std::make_unique<Simulation>(c);  // throws before anything changes
        playing_ = false;
        config_ = c;
        sim_ = std::move(fresh);
    } else {
        throw std::invalid_argument("unknown action '" + action + "'");
    }
    wake_.notify_all();
    return stateLocked();
}

int serve(ExperimentConfig config, const std::string& webDir, int port) {
    Runner runner(std::move(config));
    httplib::Server http;
    auto send = [](httplib::Response& res, const json& j) { res.set_content(j.dump(), "application/json"); };
    // Runs a handler and turns exceptions into JSON errors.
    auto route = [&](auto handler) {
        return [handler, send](const httplib::Request& req, httplib::Response& res) {
            auto fail = [&](int code, const std::string& text) {
                res.status = code;
                send(res, {{"error", text}});
            };
            try {
                send(res, handler(req));
            } catch (const std::out_of_range& e) {
                fail(404, e.what());
            } catch (const std::invalid_argument& e) {
                fail(400, e.what());
            } catch (const json::exception& e) {
                fail(400, e.what());
            } catch (const std::exception& e) {
                fail(500, e.what());
            }
        };
    };
    auto number = [](const httplib::Request& req, const char* key, int fallback) {
        if (!req.has_param(key)) return fallback;
        try {
            return std::stoi(req.get_param_value(key));
        } catch (const std::exception&) {
            throw std::invalid_argument(std::string(key) + " must be a number");
        }
    };
    using Req = const httplib::Request&;
    http.Get("/api/state", route([&](Req) { return runner.state(); }));
    http.Get("/api/metrics", route([](Req) { return metricInfoJson(); }));
    http.Get("/api/map", route([&, number](Req r) { return runner.map(number(r, "world", 0)); }));
    http.Get("/api/history", route([&, number](Req r) { return runner.history(number(r, "world", 0), number(r, "since", -1)); }));
    http.Get("/api/citizens", route([&, number](Req r) {
        return runner.citizens(number(r, "world", 0), r.get_param_value("q"), std::clamp(number(r, "limit", 100), 1, 500));
    }));
    http.Get("/api/citizen", route([&, number](Req r) { return runner.citizen(number(r, "world", 0), number(r, "id", -1)); }));
    http.Get("/api/journal", route([&, number](Req r) {
        return runner.journal(number(r, "world", 0), std::clamp(number(r, "limit", 100), 1, 2000));
    }));
    http.Post("/api/control", route([&](Req r) {
        // A page on another site cannot send this content type without permission.
        if (r.get_header_value("Content-Type").rfind("application/json", 0) != 0)
            throw std::invalid_argument("Content-Type must be application/json");
        return runner.control(json::parse(r.body));
    }));
    if (!webDir.empty() && !http.set_mount_point("/", webDir)) {
        std::fprintf(stderr, "no such web folder: %s\n", webDir.c_str());
        return 2;
    }
    std::printf("clover on http://127.0.0.1:%d\n", port);
    std::fflush(stdout);
    // This computer only: the API has no sign-in.
    if (!http.listen("127.0.0.1", port)) {
        std::fprintf(stderr, "cannot listen on port %d\n", port);
        return 1;
    }
    return 0;
}
