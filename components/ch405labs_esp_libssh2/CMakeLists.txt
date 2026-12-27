idf_component_register( SRC_DIRS        "./libssh2/src"
                        EXCLUDE_SRCS    "./libssh2/src/blowfish.c"
                        INCLUDE_DIRS    "./libssh2/include"
                                        "./libssh2_config"
                        REQUIRES        mbedtls)
# blowfish.c is included directly by bcrypt_pbkdf.c.
target_compile_definitions(${COMPONENT_LIB} PRIVATE HAVE_CONFIG_H)
