import { Plugin, TFile, TFolder, Notice, PluginSettingTab, Setting, App } from 'obsidian';
import { simpleParser } from 'mailparser';
import * as crypto from 'crypto';

interface EmailProcessorSettings {
    sourceFolder: string;
    targetFolder: string;
    autoProcess: boolean;
    processingScope: 'anywhere' | 'sourceFolder';
    recursiveProcessing: boolean;
}

const DEFAULT_SETTINGS: EmailProcessorSettings = {
    sourceFolder: 'Emails',
    targetFolder: 'Email_notes',
    autoProcess: true,
    processingScope: 'sourceFolder', // 'anywhere' or 'sourceFolder'
    recursiveProcessing: false
};

export default class EmailProcessorPlugin extends Plugin {
    settings: EmailProcessorSettings;

    async onload() {

        await this.loadSettings();

        this.addCommand({
            id: 'process-emails',
            name: 'Process email files',
            callback: () => this.processAllEmails()
        });

        this.addSettingTab(new EmailProcessorSettingTab(this.app, this));

        // Watch for new .eml files based on settings
        this.registerEvent(
            this.app.vault.on('create', (file) => {
                if (this.settings.autoProcess && 
                    file instanceof TFile && 
                    this.shouldProcessFile(file)) {
                    console.log(`Auto-processing: ${file.path}`);
                    this.processEmailFile(file);
                }
            })
        );

        // Add a status bar item to show plugin is active
        this.addStatusBarItem().createEl('span', {
            text: '📧 Email Processor',
            attr: { style: 'margin-right: 10px; opacity: 0.7;' }
        });
    }

    async loadSettings() {
        this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    }

    async saveSettings() {
        await this.saveData(this.settings);
    }

    /**
     * a helper method to check if a file should be processed based on settings
     */
    shouldProcessFile(file: TFile): boolean {
        // Only process .eml files
        if (file.extension !== 'eml') return false;
        
        // If processing anywhere, always process
        if (this.settings.processingScope === 'anywhere') {
            return true;
        }
        
        // Otherwise, check if in source folder
        const sourceFolderPath = this.settings.sourceFolder;
        const filePath = file.path;
        
        // If source folder is empty or just a slash, treat as root
        if (!sourceFolderPath || sourceFolderPath === '' || sourceFolderPath === '/') {
            // Files in root have no parent or are directly in root
            return !filePath.includes('/');
        }
        
        // Normalize paths (remove trailing slash if present)
        const normalizedSourcePath = sourceFolderPath.replace(/\/$/, '');
        const normalizedFilePath = filePath;
        
        if (this.settings.recursiveProcessing) {
            // Process if file is in source folder or any subfolder
            // Check if file path starts with source folder path + '/'
            // or is exactly the source folder path (if the folder itself is a file? shouldn't happen)
            return normalizedFilePath.startsWith(normalizedSourcePath + '/') ||
                normalizedFilePath === normalizedSourcePath;
        } else {
            // Process only if file is directly in source folder (not in subfolders)
            const parentPath = file.parent ? file.parent.path : '';
            return parentPath === normalizedSourcePath;
        }
    }


    formatAddress(address: any): string {
        if (!address) return 'Unknown';
        
        if (Array.isArray(address)) {
            return address.map(addr => this.formatSingleAddress(addr)).join(', ');
        }
        
        return this.formatSingleAddress(address);
    }

    formatSingleAddress(addr: any): string {
        // Try to get the text representation first (e.g., "Name <email@example.com>")
        if (addr.text) return addr.text;
        
        // Fall back to just the email address
        if (addr.address) return addr.address;
        
        // If we have both name and address, combine them
        if (addr.name && addr.address) {
            return `${addr.name} <${addr.address}>`;
        }
        
        // Last resort
        return 'Unknown';
    }
    
    /**
     * Normalize folder path (remove trailing slashes, handle edge cases)
     */
    normalizeFolderPath(path: string): string {
        if (!path || path === '' || path === '/') {
            return '';
        }
        // Remove leading and trailing slashes
        return path.replace(/^\/+|\/+$/g, '');
    }

    /**
     * Ensure a folder exists, create it if it doesn't
     */
    async ensureFolderExists(folderPath: string): Promise<TFolder> {
        const normalizedPath = this.normalizeFolderPath(folderPath);
        
        if (normalizedPath === '') {
            // Root folder - return root as TFolder
            return this.app.vault.getRoot();
        }
        
        let folder = this.app.vault.getAbstractFileByPath(normalizedPath);
        
        if (!folder) {
            // Create folder if it doesn't exist
            await this.app.vault.createFolder(normalizedPath);
            folder = this.app.vault.getAbstractFileByPath(normalizedPath);
        }
        
        if (!folder || !(folder instanceof TFolder)) {
            throw new Error(`Path exists but is not a folder: ${normalizedPath}`);
        }
        
        return folder;
    }

    async processAllEmails() {
        let emlFiles: TFile[] = [];
        
        if (this.settings.processingScope === 'anywhere') {
            // Process all .eml files in the entire vault
            emlFiles = this.getAllEmlFilesInVault();
        } else {
            // Process from source folder
            const sourceFolderPath = this.settings.sourceFolder;
            
            // Handle empty source folder (root)
            if (!sourceFolderPath || sourceFolderPath === '' || sourceFolderPath === '/') {
                // Source is root folder
                const rootFiles = this.app.vault.getRoot().children;
                emlFiles = rootFiles.filter(
                    f => f instanceof TFile && f.extension === 'eml'
                ) as TFile[];
                
                if (this.settings.recursiveProcessing && emlFiles.length === 0) {
                    // If recursive and no files in root, we need to search all folders
                    emlFiles = this.getAllEmlFilesInVault();
                }
            } else {
                // Get the source folder (could be nested)
                const sourceFolder = this.app.vault.getAbstractFileByPath(sourceFolderPath);
                
                if (!sourceFolder || !(sourceFolder instanceof TFolder)) {
                    new Notice(`Source folder "${sourceFolderPath}" does not exist.`);
                    return;
                }
                
                if (this.settings.recursiveProcessing) {
                    // Get all .eml files recursively from this folder
                    this.getFilesRecursively(sourceFolder, emlFiles);
                } else {
                    // Get .eml files only in the root of source folder
                    emlFiles = sourceFolder.children.filter(
                        f => f instanceof TFile && f.extension === 'eml'
                    ) as TFile[];
                }
            }
        }
        
        if (emlFiles.length === 0) {
            new Notice('No .eml files found to process.');
            return;
        }

        new Notice(`Processing ${emlFiles.length} email file(s)...`);
        
        for (const file of emlFiles) {
            await this.processEmailFile(file);
        }
        
        new Notice(`Processed ${emlFiles.length} email file(s).`);
    }    

    /**
     * Get all .eml files in the entire vault recursively
     */
    getAllEmlFilesInVault(): TFile[] {
        const emlFiles: TFile[] = [];
        const allFiles = this.app.vault.getFiles();
        
        for (const file of allFiles) {
            if (file.extension === 'eml') {
                emlFiles.push(file);
            }
        }
        
        return emlFiles;
    }

    /**
     * Get files recursively from a folder
     */
    getFilesRecursively(folder: TFolder, files: TFile[]) {
        for (const child of folder.children) {
            if (child instanceof TFile && child.extension === 'eml') {
                files.push(child);
            } else if (child instanceof TFolder) {
                this.getFilesRecursively(child, files);
            }
        }
    }

    /**
     * Convert HTML to markdown-friendly text with preserved formatting and paragraphs
     */
    htmlToMarkdown(html: string): string {
        if (!html) return '';
        
        let text = html;
        
        // First, handle block-level elements that should create paragraph breaks
        // Add newlines before and after block elements
        const blockElements = [
            'p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
            'ul', 'ol', 'li', 'blockquote', 'pre', 'table', 'tr'
        ];
        
        blockElements.forEach(tag => {
            const regex = new RegExp(`<${tag}[^>]*>`, 'gi');
            const closeRegex = new RegExp(`</${tag}>`, 'gi');
            text = text.replace(regex, `\n\n`);
            text = text.replace(closeRegex, `\n\n`);
        });
        
        // Handle line breaks
        text = text.replace(/<br\s*\/?>/gi, '\n');
        text = text.replace(/<hr\s*\/?>/gi, '\n---\n');
        
        // Handle headings with proper markdown
        text = text.replace(/<h1[^>]*>(.*?)<\/h1>/gi, '\n# $1\n');
        text = text.replace(/<h2[^>]*>(.*?)<\/h2>/gi, '\n## $1\n');
        text = text.replace(/<h3[^>]*>(.*?)<\/h3>/gi, '\n### $1\n');
        text = text.replace(/<h4[^>]*>(.*?)<\/h4>/gi, '\n#### $1\n');
        text = text.replace(/<h5[^>]*>(.*?)<\/h5>/gi, '\n##### $1\n');
        text = text.replace(/<h6[^>]*>(.*?)<\/h6>/gi, '\n###### $1\n');
        
        // Handle lists
        text = text.replace(/<ul[^>]*>/gi, '\n');
        text = text.replace(/<\/ul>/gi, '\n');
        text = text.replace(/<ol[^>]*>/gi, '\n');
        text = text.replace(/<\/ol>/gi, '\n');
        text = text.replace(/<li[^>]*>(.*?)<\/li>/gi, '- $1\n');
        
        // Handle blockquotes
        text = text.replace(/<blockquote[^>]*>/gi, '\n> ');
        text = text.replace(/<\/blockquote>/gi, '\n');
        text = text.replace(/\n>\s*\n>/g, '\n> '); // Handle nested quotes
        
        // Handle code blocks
        text = text.replace(/<pre[^>]*><code[^>]*>(.*?)<\/code><\/pre>/gis, '\n```\n$1\n```\n');
        text = text.replace(/<code[^>]*>(.*?)<\/code>/gi, '`$1`');
        
        // Handle bold and italic
        text = text.replace(/<(strong|b)[^>]*>(.*?)<\/(strong|b)>/gi, '**$2**');
        text = text.replace(/<(em|i)[^>]*>(.*?)<\/(em|i)>/gi, '*$2*');
        
        // Handle links
        text = text.replace(/<a[^>]*href=["']([^"']*)["'][^>]*>(.*?)<\/a>/gi, '[$2]($1)');
        
        // Handle images
        text = text.replace(/<img[^>]*src=["']([^"']*)["'][^>]*>/gi, '![]($1)');
        
        // Remove any remaining HTML tags
        text = text.replace(/<[^>]*>/g, '');
        
        // Decode HTML entities
        text = text.replace(/&nbsp;/g, ' ');
        text = text.replace(/&amp;/g, '&');
        text = text.replace(/&lt;/g, '<');
        text = text.replace(/&gt;/g, '>');
        text = text.replace(/&quot;/g, '"');
        text = text.replace(/&#39;/g, "'");
        text = text.replace(/&ldquo;/g, '"');
        text = text.replace(/&rdquo;/g, '"');
        text = text.replace(/&mdash;/g, '—');
        text = text.replace(/&ndash;/g, '–');
        
        // Clean up excessive newlines
        text = text.replace(/\n\s*\n\s*\n/g, '\n\n');
        text = text.replace(/^\n+|\n+$/g, '');
        
        // Ensure paragraphs are separated by blank lines
        text = text.replace(/([^\n])\n([^\n])/g, '$1\n\n$2');
        
        return text;
    }
    
    async processEmailFile(emlFile: TFile) {
        try {
            const content = await this.app.vault.readBinary(emlFile);
            const buffer = Buffer.from(content);
            const parsed = await simpleParser(buffer);
            const subject = parsed.subject || '(no subject)';
            
            // Handle email addresses safely
            const from = this.formatAddress(parsed.from);
            const to = this.formatAddress(parsed.to);
            const date = parsed.date ? parsed.date.toISOString() : 'Unknown';
            
            // Get email body - preserve formatting
            let body = '';
            if (parsed.text) {
                // Plain text emails already have proper line breaks
                body = this.formatTextForMarkdown(parsed.text);
            } else if (parsed.html) {
                // Convert HTML to markdown-friendly text with preserved structure
                body = this.htmlToMarkdown(parsed.html);
            } else {
                body = '(No body)';
            }

            let markdown = `# ${subject}\n\n`;
            markdown += `**From:** ${from}\n`;
            markdown += `**To:** ${to}\n`;
            markdown += `**Date:** ${date}\n\n`;
            markdown += `${body}\n\n`;

            if (parsed.attachments && parsed.attachments.length > 0) {
                markdown += `---\n\n## Attachments\n\n`;
                for (const att of parsed.attachments) {
                    let ext = '';
                    if (att.filename && att.filename.includes('.')) {
                        ext = att.filename.split('.').pop()!.toLowerCase();
                    } else if (att.contentType) {
                        const mimeMatch = att.contentType.match(/\/([^;]+)/);
                        if (mimeMatch) ext = mimeMatch[1].toLowerCase();
                    }
                    if (!ext) ext = 'bin';

                    const hash = crypto.createHash('sha256');
                    hash.update(att.content);
                    const hashHex = hash.digest('hex');
                    const attachmentFileName = `${hashHex}.${ext}`;

                    const attachmentFolderPath = `${this.settings.targetFolder}/${ext}`.replace(/\/+/g, '/');
                    const attachmentPath = `${attachmentFolderPath}/${attachmentFileName}`.replace(/\/+/g, '/');

                    // Ensure attachment folder exists
                    let attachmentFolder = this.app.vault.getAbstractFileByPath(attachmentFolderPath);
                    if (!attachmentFolder) {
                        await this.app.vault.createFolder(attachmentFolderPath);
                        attachmentFolder = this.app.vault.getAbstractFileByPath(attachmentFolderPath);
                    }
                    
                    // Check if attachmentFolder exists and is a folder
                    if (!attachmentFolder || !(attachmentFolder instanceof TFolder)) {
                        console.error(`Failed to create attachment folder: ${attachmentFolderPath}`);
                        continue;
                    }

                    if (!this.app.vault.getAbstractFileByPath(attachmentPath)) {
                        await this.app.vault.createBinary(attachmentPath, att.content);
                    }

                    const isImage = att.contentType && att.contentType.startsWith('image/');
                    if (isImage) {
                        markdown += `![[${attachmentPath}]]\n`;
                    } else {
                        markdown += `[[${attachmentPath}|${att.filename || attachmentFileName}]]\n`;
                    }
                }
            }

            const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
            
            // Improved slug generation that preserves Unicode characters
            const subjectSlug = this.slugify(subject);
            
            let noteFileName = `${timestamp}_${subjectSlug}.md`;
            let notePath = `${this.settings.targetFolder}/${noteFileName}`;
            
            // Normalize note path (remove double slashes)
            notePath = notePath.replace(/\/+/g, '/');
            
            let counter = 1;
            while (this.app.vault.getAbstractFileByPath(notePath)) {
                noteFileName = `${timestamp}_${subjectSlug}_${counter}.md`;
                notePath = `${this.settings.targetFolder}/${noteFileName}`.replace(/\/+/g, '/');
                counter++;
            }

            // Ensure target folder exists (handles nested paths)
            const targetFolderPath = this.normalizeFolderPath(this.settings.targetFolder);
            let targetFolder: TFolder;

            if (targetFolderPath === '') {
                targetFolder = this.app.vault.getRoot();
            } else {
                targetFolder = await this.ensureFolderExists(targetFolderPath);
            }

            // Create the note
            await this.app.vault.create(notePath, markdown);
            
            // Delete the original .eml file
            await this.app.vault.delete(emlFile);

            new Notice(`Processed: ${emlFile.name} -> ${noteFileName}`);
            } 

        catch (error) {
            console.error(`Failed to process ${emlFile.path}:`, error);
            new Notice(`Error processing ${emlFile.name}: ${error.message}`);
        }
    }

    /**
     * Convert a string to a filesystem-safe slug
     * Preserves Unicode characters (Cyrillic, etc.) while replacing invalid filename characters
     */
    slugify(text: string): string {
        // Trim and limit length
        let slug = text.trim();
        
        // Replace invalid filename characters with underscore
        // Invalid chars on most filesystems: \ / : * ? " < > | and control characters
        slug = slug.replace(/[\\/:*?"<>|]/g, '_');
        
        // Replace spaces and other whitespace with underscore
        slug = slug.replace(/\s+/g, '_');
        
        // Remove any remaining control characters
        slug = slug.replace(/[\x00-\x1f\x7f]/g, '');
        
        // Limit length to 100 characters (keeping it readable)
        if (slug.length > 100) {
            slug = slug.slice(0, 100);
        }
        
        // Remove trailing underscores
        slug = slug.replace(/_+$/, '');
        
        // If slug is empty after processing, use a default
        if (slug.length === 0) {
            slug = 'email';
        }
        
        return slug;
    }

    /**
     * Format plain text for markdown, preserving line breaks and paragraphs
     */
    formatTextForMarkdown(text: string): string {
        // Split into lines
        let lines = text.split('\n');
        let formattedLines = [];
        let inParagraph = false;
        let paragraphLines = [];
        
        for (let i = 0; i < lines.length; i++) {
            let line = lines[i];
            
            // Check if line is empty or only whitespace
            if (line.trim() === '') {
                // End current paragraph if we're in one
                if (inParagraph && paragraphLines.length > 0) {
                    // Join paragraph lines and add double line break
                    formattedLines.push(paragraphLines.join(' '));
                    formattedLines.push(''); // Add blank line for paragraph separation
                    paragraphLines = [];
                    inParagraph = false;
                } else {
                    // Preserve intentional blank lines
                    formattedLines.push('');
                }
            } else {
                // This is content - add to current paragraph
                inParagraph = true;
                paragraphLines.push(line.trim());
            }
        }
        
        // Handle any remaining paragraph
        if (inParagraph && paragraphLines.length > 0) {
            formattedLines.push(paragraphLines.join(' '));
        }
        
        // Join all lines
        let formattedText = formattedLines.join('\n');
        
        // Trim excessive newlines
        formattedText = formattedText.replace(/\n{3,}/g, '\n\n');
        
        return formattedText;
    }

    
}

class EmailProcessorSettingTab extends PluginSettingTab {
    plugin: EmailProcessorPlugin;

    constructor(app: App, plugin: EmailProcessorPlugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    display(): void {
        const { containerEl } = this;
        containerEl.empty();

        // Auto-process toggle
        new Setting(containerEl)
            .setName('Auto‑process new emails')
            .setDesc('Automatically process .eml files when they are created')
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.autoProcess)
                .onChange(async (value) => {
                    this.plugin.settings.autoProcess = value;
                    await this.plugin.saveSettings();
                }));

        // Add a separator
        containerEl.createEl('hr', { attr: { style: 'margin: 15px 0;' } });

        // Processing scope
        new Setting(containerEl)
            .setName('Processing scope')
            .setDesc('Where to look for .eml files')
            .addDropdown(dropdown => dropdown
                .addOption('anywhere', 'Anywhere in vault')
                .addOption('sourceFolder', 'Only in source folder')
                .setValue(this.plugin.settings.processingScope)
                .onChange(async (value: 'anywhere' | 'sourceFolder') => {
                    this.plugin.settings.processingScope = value;
                    await this.plugin.saveSettings();
                    // Refresh display to show/hide folder settings
                    this.display();
                }));

        // Only show source folder settings if scope is 'sourceFolder'
        if (this.plugin.settings.processingScope === 'sourceFolder') {
            // Source folder setting
            new Setting(containerEl)
                .setName('Source folder')
                .setDesc('Folder containing .eml files (can be nested, e.g., "Inbox/Emails" or "Projects/Email Imports")')
                .addText(text => text
                    .setPlaceholder('Emails or Inbox/Emails')
                    .setValue(this.plugin.settings.sourceFolder)
                    .onChange(async (value) => {
                        const normalizedPath = value.replace(/^\/+|\/+$/g, '');
                        this.plugin.settings.sourceFolder = normalizedPath;
                        await this.plugin.saveSettings();
                    }));
            
            // Add a note about nested folders
            const noteEl = containerEl.createEl('div', {
                attr: { style: 'margin-top: -10px; margin-bottom: 15px; font-size: 0.8em; color: var(--text-muted);' }
            });
            noteEl.setText('💡 Examples: "Emails", "Inbox/Emails", "Projects/Email Imports"');

            // Recursive processing toggle
            new Setting(containerEl)
                .setName('Process subfolders recursively')
                .setDesc('Also process .eml files in subfolders of the source folder')
                .addToggle(toggle => toggle
                    .setValue(this.plugin.settings.recursiveProcessing)
                    .onChange(async (value) => {
                        this.plugin.settings.recursiveProcessing = value;
                        await this.plugin.saveSettings();
                        // Refresh display to update description
                        this.display();
                    }));
        }

        // Add a separator
        containerEl.createEl('hr', { attr: { style: 'margin: 15px 0;' } });

        // Target folder setting
        new Setting(containerEl)
            .setName('Target folder')
            .setDesc('Folder where markdown notes will be saved (relative to vault root)')
            .addText(text => text
                .setPlaceholder('Email_notes')
                .setValue(this.plugin.settings.targetFolder)
                .onChange(async (value) => {
                    this.plugin.settings.targetFolder = value;
                    await this.plugin.saveSettings();
                }));

        // Add description section
        containerEl.createEl('hr');
        containerEl.createEl('p', {
            text: '📧 How it works:',
            attr: { style: 'font-weight: bold; margin-top: 1em;' }
        });
        
        const description = containerEl.createEl('div', {
            attr: { style: 'font-size: 0.9em; color: var(--text-muted); margin-top: 0.5em;' }
        });
        
        if (this.plugin.settings.processingScope === 'anywhere') {
            description.setText('• Any .eml file created anywhere in your vault will be processed automatically\n• Manual processing will find all .eml files in your entire vault');
        } else {
            let scopeText = '• Only .eml files in the source folder';
            if (this.plugin.settings.recursiveProcessing) {
                scopeText += ' and its subfolders';
            }
            scopeText += ' will be processed\n• Manual processing will only look in the source folder';
            description.setText(scopeText);
        }
        
        description.createEl('br');
        description.createEl('span', {
            text: '• After processing, the original .eml file is deleted\n• Attachments are saved in subfolders named by file type\n• Note filenames include timestamp and email subject'
        });
    }
}