idf_component_register(
    SRCS
        "src/ts_webui.c"
        "src/ts_webui_api.c"
        "src/ts_web_security.c"
        "src/ts_vault.c"
        "src/ts_webui_ws.c"
        "src/ts_ws_subscriptions.c"
        "src/ts_ws_transport.c"
        "src/ts_ws_operation.c"
    INCLUDE_DIRS
        "include"
    REQUIRES
        ts_core
        ts_net
        ts_api
        ts_security
        ts_storage
        ts_console
        ts_automation
        esp_http_server
    PRIV_REQUIRES
        espressif__cjson
        mbedtls
        esp-tls
        ts_license
        esp_timer
        nvs_flash

        ts_drivers
)

# Keep both forms for local tools and browser tests. Only web_spiffs is flashed.
set(WEB_SRC_DIR "${CMAKE_CURRENT_SOURCE_DIR}/web")
set(WEB_RAW_DIR "${CMAKE_CURRENT_BINARY_DIR}/web_raw")
set(WEB_BUILD_DIR "${CMAKE_CURRENT_BINARY_DIR}/web_optimized")
set(WEB_IMAGE_DIR "${CMAKE_CURRENT_BINARY_DIR}/web_spiffs")
set(MINIFY_SCRIPT "${CMAKE_CURRENT_SOURCE_DIR}/../../tools/minify_web.py")

if(EXISTS "${WEB_SRC_DIR}" AND NOT CMAKE_SCRIPT_MODE_FILE)
    file(GLOB_RECURSE WEB_ALL_FILES CONFIGURE_DEPENDS "${WEB_SRC_DIR}/*")
    set(WEB_CLIENT "${CMAKE_CURRENT_SOURCE_DIR}/frontend")
    find_program(WEB_NPM npm REQUIRED)
    file(GLOB_RECURSE WEB_CLIENT_FILES CONFIGURE_DEPENDS
        "${WEB_CLIENT}/src/*" "${WEB_CLIENT}/tools/*")
    list(APPEND WEB_ALL_FILES ${WEB_CLIENT_FILES}
        "${WEB_CLIENT}/index.html" "${WEB_CLIENT}/package.json"
        "${WEB_CLIENT}/package-lock.json" "${WEB_CLIENT}/vite.config.ts"
        "${WEB_CLIENT}/tsconfig.json" "${WEB_CLIENT}/LICENSE.liquid-glass")
    # A removed source must invalidate the stamp even when no remaining file changed.
    set(WEB_LIST "${CMAKE_CURRENT_BINARY_DIR}/web-files.txt")
    file(GENERATE OUTPUT "${WEB_LIST}" CONTENT "${WEB_ALL_FILES}")
    set(WEB_STAMP "${CMAKE_CURRENT_BINARY_DIR}/web.stamp")
    add_custom_command(
        OUTPUT "${WEB_STAMP}"
        COMMAND ${CMAKE_COMMAND} -E remove_directory "${WEB_BUILD_DIR}"
        COMMAND ${CMAKE_COMMAND} -E remove_directory "${WEB_IMAGE_DIR}"
        COMMAND ${CMAKE_COMMAND} -E remove_directory "${WEB_RAW_DIR}"
        COMMAND "${WEB_NPM}" --prefix "${WEB_CLIENT}" run build -- "${WEB_RAW_DIR}"
        COMMAND ${CMAKE_COMMAND} -E copy_directory "${WEB_RAW_DIR}" "${WEB_BUILD_DIR}"
        COMMAND ${PYTHON} "${MINIFY_SCRIPT}" "${WEB_BUILD_DIR}" --gzip --stamp-assets
                --spiffs-dir "${WEB_IMAGE_DIR}"
        COMMAND ${CMAKE_COMMAND} -E touch "${WEB_STAMP}"
        DEPENDS "${WEB_LIST}" ${WEB_ALL_FILES} "${MINIFY_SCRIPT}"
        COMMENT "Minifying web assets and staging one representation per SPIFFS file"
        VERBATIM
    )
    add_custom_target(optimize_web ALL DEPENDS "${WEB_STAMP}")
    spiffs_create_partition_image(www ${WEB_IMAGE_DIR} FLASH_IN_PROJECT DEPENDS optimize_web)
endif()
