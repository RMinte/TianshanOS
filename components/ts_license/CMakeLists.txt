idf_component_register(SRCS "src/license.c" "src/verify.c" "src/store.c" "src/platform.c"
    INCLUDE_DIRS "include"
    PRIV_INCLUDE_DIRS "../ts_security/src" "../ts_api/include"
    REQUIRES espressif__cjson
    PRIV_REQUIRES ts_security ts_drivers nvs_flash esp_app_format efuse esp_hw_support mbedtls)
