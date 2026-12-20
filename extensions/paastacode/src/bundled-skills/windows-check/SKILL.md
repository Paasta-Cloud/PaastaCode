---
name: windows-check
description: عیب‌یابی ابزارها و خطاهای ساخت در PowerShell
---
Use when diagnosing Windows builds or missing tools. Respect the project's approval settings.
Identify required versions from the relevant manifest fields first. Use PowerShell only if available. Check just the named tools via Get-Command -Name <tool> -ErrorAction SilentlyContinue | Select-Object Name,Version,Source and their supported version flags. Compare the resolved executable to the manifest. Never dump environment variables.
For a failed build, use Select-String -LiteralPath <log> -Pattern 'error|failed' -Context 1,2 | Select-Object -First 4 on the relevant existing log. Quote only the first actionable error and source location. Propose a focused verification command. Do not install tools or change execution policy during diagnosis.
