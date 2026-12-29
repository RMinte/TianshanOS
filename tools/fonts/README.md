# LED 矩阵字体

`400.ttf` 是原始字体。`pixel9x9.bdf` 是用 otf2bdf 转换得到的位图源文件。要从仓库根目录重新生成默认字体，请运行以下命令。

```sh
python3 tools/bdf2fnt.py tools/fonts/pixel9x9.bdf sdcard/fonts/pixel9x9.fnt --width 9 --height 9
```

设备只读取 SD 卡上 `/sdcard/fonts/` 下的 `.fnt` 文件。把生成的 `pixel9x9.fnt` 上传到这个目录即可。补齐 SD 卡目录不会自动安装字体。
