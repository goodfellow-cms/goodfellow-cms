---
"@goodfellow-cms/expo": patch
---

Apps follow no manifest naming a text file as their manifest in another case or spelling (`Manifest.json`), or in their `media/` folder, where it could take a picture's place. `fileStorage()` checks that every file it reads, writes, removes, or downloads is inside its folder by the address the phone's file system gives it, shows a downloaded picture from the file it asked for, and takes only a plain folder name within the app's documents, never `..` or the documents folder itself.
