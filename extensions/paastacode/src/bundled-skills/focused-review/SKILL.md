---
name: focused-review
description: بررسی تغییرات Git با خواندن بخش‌های مرتبط
---
Use when reviewing uncommitted changes. Start with git status --short and git diff --stat HEAD. In a repository without HEAD, inspect staged and unstaged changes separately. Include untracked source files relevant to the request.
Prioritize changed behavior, tests and public interfaces. Use git diff -U2 HEAD -- <path> on selected files and rg -n -m 5 for their callers. Read surrounding code only when needed. Skip generated output unless it is the subject of review. Never print secrets. Report concrete regressions with file and line, verification performed and any gaps in coverage. Leave the working tree and index untouched.
