# First steps with your RM-01

TianshanOS 0.8.1　[简体中文](QUICK_START.md) · [Documentation](README_EN.md)

1. **Find the management address.** Join a trusted management network. Use the address supplied for the OOB Management Computer. The Inference and Application Computers have their own addresses. If the address changed, ask your network administrator for the controller’s current address.
2. **Sign in.** Open the address in a browser. Use the trusted HTTPS address if available. Leave the username as `admin` and enter the device password. If prompted, choose a long, unique password and sign in again.
3. **Check the device.** Open **System → System overview** to check firmware, time, and power. The **Device panel** has controls for both computers. A network interruption can make the Application Computer appear offline. Check the actual power state before pressing its button.
4. **Try a model.** If a model card is available, select **Start** and wait for **Ready**. If you see only a running process, test the model in your application. Ask the operator to check the rules if the card is missing.
5. **Check licenses.** You can dismiss the activation reminder for now. To register, open **Security → Device identity and licensing**. Check device activation, TTI, and each computer’s encryption license separately. See the [security index](guides/security/guide.en.md).

Before changing network settings, note the old address and keep another way to connect until the new address works. Before updating, check the [upgrade instructions](guides/0.8.1/en-US/admin.md#check-your-current-version-and-upgrade-path) and back up your settings and SD card.

See the [user guides](guides/README_EN.md) for details. Use `admin` for daily tasks and `root` for accounts, automation editing, and the terminal.
