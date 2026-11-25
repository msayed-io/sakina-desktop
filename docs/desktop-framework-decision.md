# قرار إطار سطح المكتب

تم اختيار **Tauri 2** لنسخة Sakina Desktop بدل تغليف Electron، لأن المشروع الحالي React/Vite ويمكن إبقاء الواجهة نفسها داخل WebView2 مع إضافة طبقة Rust سطح مكتب صغيرة. يدعم Tauri على Windows مخرجات NSIS وMSI، وتوضح وثائقه أن مثبت Windows يمكن بناؤه عبر `tauri build`، مع إمكان تثبيت WebView2 تلقائيًا عبر bootstrapper.

يستخدم المشروع `tauri-plugin-updater` مع توقيع إلزامي للتحديثات. عند كل دفع إلى `main` يحسب Workflow إصدارًا جديدًا، يبني مثبت Windows، ينشئ ملفات التحديث الموقعة، يرفع Release، وينشر `latest.json` الذي يقرأه التطبيق عند التشغيل ثم ينزّل التحديث ويعيد التشغيل.

المراجع الرسمية:

- [1]: https://v2.tauri.app/distribute/windows-installer/ "Tauri Windows Installer"
- [2]: https://v2.tauri.app/plugin/updater/ "Tauri Updater Plugin"
- [3]: https://electronjs.org/docs/latest/tutorial/updates "Electron Updating Applications"
