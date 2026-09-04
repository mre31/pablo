# Pablo ⚡

> **Pablo** is a local computer-use, Linux & Windows desktop troubleshooting agent CLI powered by TypeScript and Google Antigravity (`agy`).

Pablo acts as an intelligent system administrator on both Linux and Windows. When you give it a problem (e.g. `pablo fix "bluetooth audio not working"` or `pablo fix "print spooler service stopped"`), it follows a strict protocol:
$$\text{Inspect} \longrightarrow \text{Diagnose} \longrightarrow \text{Modify} \longrightarrow \text{Verify} \longrightarrow \text{Report}$$

---

## 🚀 Installation & Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Build the CLI:**
   ```bash
   npm run build
   ```

3. **Link globally (so `pablo` is executable anywhere):**
   ```bash
   npm link
   ```

---

## 🛠️ Usage

### 1. Fix an Issue
Directly troubleshoot and repair a problem on your computer:
```bash
pablo fix "docker daemon permission denied"
```

With auto-approve permissions (`-y`):
```bash
pablo fix "nginx service failed to start" -y
```

Interactive session mode (`-i`):
```bash
pablo fix "configure dual monitor layout on Wayland" -i
```

### 2. Inspect & Diagnose (Read-only / Safe Mode)
Diagnose without applying changes:
```bash
pablo inspect "why is port 8080 occupied"
```

### 3. Ask a Question
Ask anything about your system or configuration:
```bash
pablo ask "how to set pipewire as default audio server"
```

### 4. Undo / Rollback
Revert modified configuration files to their pre-fix state:
```bash
# Undo the most recent fix:
pablo undo

# List all available restore points:
pablo undo --list

# Restore a specific session:
pablo undo session_2026-08-14T17-08-00
```

Rollback safety notes:
- Pablo automatically restores only changes backed by runtime-observed metadata.
- A newly created file is removed only while its recorded fingerprint still matches; files changed afterward are preserved.
- Legacy or unverified created-file records and directories are never deleted automatically.
- Package, service, registry, and arbitrary shell-command side effects are audit-assisted and may require agent verification; they are not guaranteed to be transactionally reversible.

### 5. Interactive Mode
Run Pablo without arguments to open the interactive menu:
```bash
pablo
```

### 6. Doctor (System Health Check)
Verify that `agy`, Node.js, and local system environment are ready:
```bash
pablo doctor
```

### 7. Dry Run
Preview the generated prompt and `agy` flags without executing:
```bash
pablo fix "test issue" --dry-run
```

---

## 🧩 Available Options
| Flag | Description |
| :--- | :--- |
| `-y, --yes` | Auto-approve tool permissions without prompting (`--dangerously-skip-permissions`) |
| `-i, --interactive` | Launch interactive session |
| `-e, --effort <low\|med\|high>` | Reasoning effort |
| `-m, --model <model>` | Set specific AI model |
| `-c, --continue` | Continue the most recent session |
| `--conversation <id>` | Resume session by ID |
| `--dry-run` | Display prompt without running `agy` |

---

## 🛡️ Core Safety Principles
- **Low Risk** (read files, inspect processes, logs): executed automatically.
- **Moderate Risk** (edit configs, restart user services): executed when necessary to fulfill task.
- **High Risk** (rm -rf, disk partitioning, firewall changes): requires explanation and confirmation.
- **Sudo**: Only used when strictly necessary, with prior explanation.
