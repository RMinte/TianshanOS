idf_component_register(
    SRCS
        "src/ts_net.c"
        "src/ts_net_manager.c"
        "src/ts_eth.c"
        "src/ts_wifi.c"
        "src/ts_dhcp_server.c"
        "src/ts_nat.c"
        "src/ts_http_server.c"
        "src/ts_http_origin.c"
        "src/ts_https_server.c"
        "src/ts_time_sync.c"
    INCLUDE_DIRS
        "include"
    REQUIRES
        ts_core
        ts_hal
        ts_storage
        ts_security
        esp_netif
        esp_eth
        esp_wifi
        esp_http_server
        esp_https_server
        lwip
        mbedtls
        mdns
    PRIV_INCLUDE_DIRS
        "private_include"
    PRIV_REQUIRES
        espressif__w5500
        driver
        esp_event
        nvs_flash
        esp_timer
)

# Refresh the UTC date on incremental builds without recompiling within a day.
add_custom_target(ts_firmware_day
    COMMAND ${CMAKE_COMMAND} -P "${CMAKE_CURRENT_SOURCE_DIR}/firmware_day.cmake"
    BYPRODUCTS "${CMAKE_CURRENT_BINARY_DIR}/ts_firmware_day.h"
    VERBATIM)
add_dependencies(${COMPONENT_LIB} ts_firmware_day)
target_include_directories(${COMPONENT_LIB} PRIVATE "${CMAKE_CURRENT_BINARY_DIR}")

# Exact public origins/authorities for intentionally hosted dashboards or proxies.
# Empty means same-origin device UI only; never derive this from incoming headers.
set(TS_HTTP_TRUSTED_ORIGINS "" CACHE STRING "Comma-separated trusted http(s) origins, no wildcards")
if(TS_HTTP_TRUSTED_ORIGINS MATCHES "[;\"\\\r\n]")
    message(FATAL_ERROR "TS_HTTP_TRUSTED_ORIGINS contains an unsafe configuration delimiter")
endif()
target_compile_definitions(${COMPONENT_LIB} PRIVATE TS_HTTP_TRUSTED_ORIGINS="${TS_HTTP_TRUSTED_ORIGINS}")
