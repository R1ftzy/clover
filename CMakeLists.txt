cmake_minimum_required(VERSION 3.24)
project(clover VERSION 0.1.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "" FORCE)
endif()

# The engine has no dependencies. It knows nothing about JSON, HTTP or files.
add_library(civ STATIC
  engine/src/builder.cpp engine/src/building.cpp engine/src/config.cpp engine/src/market.cpp
  engine/src/metrics.cpp engine/src/mind.cpp engine/src/plan.cpp engine/src/world.cpp)
target_include_directories(civ PUBLIC engine/include PRIVATE engine/src)
if(MSVC)
  target_compile_options(civ PUBLIC /W4 /fp:precise /utf-8)
  target_compile_definitions(civ PUBLIC NOMINMAX _CRT_SECURE_NO_WARNINGS)
else()
  # No fused multiply-add: it would change results between CPUs.
  target_compile_options(civ PUBLIC -Wall -Wextra -ffp-contract=off)
endif()

include(FetchContent)
FetchContent_Declare(json
  URL https://github.com/nlohmann/json/releases/download/v3.11.3/json.tar.xz
  URL_HASH SHA256=d6c65aca6b1ed68e7a182f4757257b107ae403032760ed6ef121c9d55e81757d)
FetchContent_Declare(httplib
  URL https://github.com/yhirose/cpp-httplib/archive/refs/tags/v0.18.3.tar.gz
  URL_HASH SHA256=a0567bcd6c3fe5cef1b329b96245119047f876b49e06cc129a36a7a8dffe173e)
set(HTTPLIB_USE_OPENSSL_IF_AVAILABLE OFF)
set(HTTPLIB_USE_ZLIB_IF_AVAILABLE OFF)
set(HTTPLIB_USE_BROTLI_IF_AVAILABLE OFF)
FetchContent_MakeAvailable(json httplib)
find_package(Threads REQUIRED)

add_library(civapp STATIC app/config_json.cpp app/batch.cpp app/server.cpp)
target_include_directories(civapp PUBLIC app)
target_link_libraries(civapp PUBLIC civ nlohmann_json::nlohmann_json httplib::httplib Threads::Threads)

add_executable(clover app/main.cpp)
target_link_libraries(clover PRIVATE civapp)

include(CTest)
if(BUILD_TESTING)
  FetchContent_Declare(Catch2
    URL https://github.com/catchorg/Catch2/archive/refs/tags/v3.7.1.tar.gz
    URL_HASH SHA256=c991b247a1a0d7bb9c39aa35faf0fe9e19764213f28ffba3109388e62ee0269c)
  FetchContent_MakeAvailable(Catch2)
  add_executable(civ_tests tests/test_economy.cpp tests/test_world.cpp tests/test_building.cpp tests/test_app.cpp tests/test_mind.cpp)
  target_link_libraries(civ_tests PRIVATE civapp Catch2::Catch2WithMain)
  list(APPEND CMAKE_MODULE_PATH ${catch2_SOURCE_DIR}/extras)
  include(Catch)
  catch_discover_tests(civ_tests DISCOVERY_MODE PRE_TEST)
endif()
