# Vault Extractor

A simple Node.js CLI tool for combining and processing Obsidian markdown files from specified vault folders.
Intended for creating consolidated exports for using within NotebookLM that cannot handle a large number of small files.

## Features

- 📁 Process multiple vault folders into single files
- ✨ Preserve YAML frontmatter with validation (LF and CRLF line endings)
- 🌳 Maintain folder structure in headings
- 🚀 Stream-based processing for memory efficiency
- 📊 Real-time progress visualization
- 📝 Detailed logging support
- ⚡ Fast and efficient file handling

## Installation

```bash
# Clone the repository
git clone https://github.com/yourusername/vault-extractor.git
cd vault-extractor

# Install dependencies (Node.js >= 20.19, pnpm via corepack)
corepack enable
pnpm install

# Link globally (optional)
pnpm link --global
```

## Quick Start

1. Generate a template configuration file:

```bash
combine-md --init-config=config.json
# OR
combine-md --init-config config.json
```

2. Edit the configuration file:

```json
{
  "vault": "/path/to/your/obsidian/vault",
  "folders": ["Projects", "Research", "Daily Notes"],
  "output": "/path/to/output/directory"
}
```

3. Run the extractor:

```bash
combine-md --config config.json
```

## Usage

### Command Line Options

```bash
combine-md [options]

Options:
  --config, -c       Path to configuration file                   [string] [required]
  --log, -l         Path to log file                             [string]
  --init-config     Path where to create template config file     [string] [requires argument]
  --help            Show help                                    [boolean]

Examples:
  combine-md --init-config=config.json     Create template config file
  combine-md --config config.json          Process vault using config file
  combine-md -c config.json -l app.log     Process vault with logging enabled
```

### Configuration File

The configuration file (`config.json`) supports the following options:

```json
{
  "vault": "/absolute/path/to/vault", // Your Obsidian vault path
  "folders": [
    // Folders to process
    "Projects", // Will create Projects.md
    "Research/Papers", // Will create "Research - Papers.md"
    "Daily Notes/2024" // Will create "Daily Notes - 2024.md"
  ],
  "output": "/path/to/output" // Output directory for combined files
}
```

### Example

Let's say you have an Obsidian vault with the following structure:

```
MyVault/
├── Projects/
│   ├── Project A/
│   │   ├── Overview.md
│   │   └── Tasks.md
│   └── Project B/
│       └── Notes.md
└── Research/
    └── Papers/
        ├── Paper1.md
        └── Paper2.md
```

With this configuration:

```json
{
  "vault": "/path/to/MyVault",
  "folders": ["Projects", "Research/Papers"],
  "output": "/path/to/output"
}
```

Running:

```bash
combine-md --config config.json --log processing.log
```

Will generate:

```
output/
├── Projects.md
└── Research - Papers.md
```

Each output file is named after the **full folder path**, with path segments joined by ` - `, so
`A/Notes` and `B/Notes` become `A - Notes.md` and `B - Notes.md` instead of overwriting each other.
If two configured folders would still map to the same file name, the run stops with an error.

Where `Projects.md` might look like:

```markdown
# Project A/Overview.md

---
title: Project A Overview
date: 2024-03-20
tags: [project, overview]
---
Project A overview content...

# Project A/Tasks.md

---
title: Project A Tasks
date: 2024-03-20
---
Project A tasks content...

# Project B/Notes.md

Project B notes content (no frontmatter)...
```

### Logging

Enable logging to track processing details:

```bash
combine-md --config config.json --log ./logs/processing.log
```

Log output includes:

- File processing status
- Invalid frontmatter warnings
- Processing statistics
- Error details (if any)

## Error Handling

The tool handles various error conditions:

- Invalid configuration
- Missing vault or folders
- Invalid frontmatter
- File access issues
- Processing errors

Errors are:

- Logged to console and log file (if specified)
- Include detailed error messages
- Maintain processing state for other files

## Development

### Running Tests

```bash
# Run all tests
pnpm test

# Run tests with coverage
pnpm test --coverage
```

### Linting

```bash
# Run linter
pnpm lint

# Fix linting issues
pnpm lint:fix
```

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

This project is licensed under the MIT License - see the LICENSE file for details.
