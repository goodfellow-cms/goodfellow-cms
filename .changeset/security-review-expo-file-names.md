---
"@goodfellow-cms/expo": patch
---

Apps follow no manifest naming a text file as their manifest, or as the `media` folder or in it, in any case or spelling (`Manifest.json`, `manifest.json/a.json`, `Media`), where it could take the place of the manifest or the pictures, nor files a case-insensitive phone can't keep side by side (`About.json` and `about.json`, or `a` and `a/b.json`). A page or picture renamed by case alone is kept on case-insensitive phones, since old files are removed before new ones are written. `fileStorage()` checks that every file it reads, writes, removes, or downloads is inside its folder by the address the phone's file system gives it, shows a downloaded picture from the file it asked for, and refuses a folder that is the app's documents folder itself or outside it (`..`).
