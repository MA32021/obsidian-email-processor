# Obsidian Email Processor

Process email files (.eml) into formatted markdown notes with attachments.

## Features

- 📧 Convert .eml files to markdown notes
- 📎 Extract and save attachments with unique hashed names
- 🔗 Add Obsidian-style links to attachments
- 🗑️ Automatically delete processed .eml files
- ⚡ Auto-process new .eml files anywhere in your vault
- 🌍 Full Unicode support (Cyrillic, Chinese, Arabic, etc.)
- 🎨 Customizable source and target folders

## Installation

### From Obsidian Community Plugins (Recommended)

1. Open Obsidian Settings
2. Go to Community Plugins and disable Safe Mode
3. Click Browse and search for "Email Processor"
4. Install the plugin
5. Enable the plugin

### Manual Installation

1. Download the latest release from GitHub
2. Extract the files to `<vault>/.obsidian/plugins/obsidian-email-processor/`
3. Reload Obsidian
4. Enable the plugin in Community Plugins settings

## Usage

1. Place `.eml` files in your configured source folder (default: `Emails/`)
2. Use the command palette to run "Process email files" for manual processing
3. Or enable auto-processing in settings to automatically process new .eml files

## Configuration

- **Source folder**: Where .eml files are stored (default: `Emails`)
- **Target folder**: Where markdown notes are saved (default: `Email_notes`)
- **Auto-process**: Automatically process new .eml files anywhere in the vault

## File Structure Example
Vault/
├── Emails/ # Place .eml files here
├── Email_notes/ # Notes and attachments
│ ├── 2026-03-21_Meeting.md
│ ├── pdf/
│ │ └── a1b2c3...pdf
│ └── jpg/
│ └── d4e5f6...jpg
└── .obsidian/plugins/obsidian-email-processor/


## Development

```bash
git clone [your-repo-url]
npm install
npm run dev
```

## Support

Report issues on GitHub
Feature requests welcome!

## License

MIT