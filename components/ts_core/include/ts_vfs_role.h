#pragma once
#include <fcntl.h>

/* The SD VFS receives the driver's local fd, not the application's fileno. */
enum { TS_F_SET_ROLE = 0x5453, TS_FD_LOG = 1, TS_FD_FONT = 2 };
