# Windows 打包说明（WhatsApp Agent）

本压缩包是**源码**，需要在 **Windows 电脑**上构建出 `.exe`。
（因为用到了原生模块 `better-sqlite3`，必须在 Windows 上编译，不能用别人 Mac 上装好的依赖。）

## 准备环境（只需一次）

1. 安装 **Node.js 20 或更高版本**（建议 LTS）：https://nodejs.org
   - 安装时勾选 "Automatically install the necessary tools"（会装好编译原生模块需要的工具）。

## 打包步骤

1. 解压本压缩包，得到 `whatsapp-pi-agent` 文件夹。
2. 打开 **PowerShell** 或 **命令提示符**，进入该文件夹：
   ```powershell
   cd 路径\whatsapp-pi-agent
   ```
3. 安装依赖（第一次会比较久，几分钟）：
   ```powershell
   npm install
   ```
4. 打包：
   ```powershell
   npm run package
   ```

## 产物位置

打包完成后，在 `release\` 文件夹里会有两个 exe：

- `WhatsApp Agent Setup 1.0.0.exe` —— **安装版**（双击安装到系统）
- `WhatsApp Agent 1.0.0.exe` —— **免安装版**（绿色单文件，直接双击运行）

把这两个其中一个发回即可。

## 可能遇到的问题

- **`npm install` 卡在 better-sqlite3 编译报错**：
  说明缺编译工具。用管理员身份打开 PowerShell 执行一次：
  ```powershell
  npm install --global windows-build-tools
  ```
  然后重新 `npm install`。
  （或单独安装 "Visual Studio Build Tools" + Python 3 也可以。）

- **打包卡在下载 Electron / 二进制**：网络问题，多重试几次，或挂代理。

## 说明

- API key 已经内置在源码的 `.env` 里，打出来的 exe 自带，用户无需再填。
- 程序数据（消息数据库、WhatsApp 登录态）会存到用户的 `%APPDATA%\WhatsApp Agent\`，不会污染安装目录。
