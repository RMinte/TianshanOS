/* Classify the already-tokenized command name. Only saved ssh exec/test
 * can take the separate automation path, never credential tools or transfers. */
static bool op_ssh_action(const char *name)
{
    const char *const restricted[] = {"ssh", "sftp", "scp", "key", "hosts", "ssh-keygen", "ssh-copy-id"};
    for (size_t i = 0; i < sizeof(restricted) / sizeof(restricted[0]); ++i) {
        if (!strcmp(name, restricted[i])) return true;
    }
    return false;
}
