# ChessLens — تحليل الشطرنج

ثلاث نسخ من نفس الكود:

| النسخة | المحرك | الاستيراد من Chess.com/Lichess | التخزين |
|---|---|---|---|
| **كمبيوتر** (Electron) | Stockfish 19 الأصلي، كل الأنوية | شغّال (عن طريق التطبيق) + صور اللاعبين | ملف مشفّر على جهازك |
| **موقع** (`chesslens-site`) على Netlify/GitHub Pages | Stockfish Lite (WASM) | شغّال مباشرة من المتصفح | متصفح المستخدم |
| **claude.ai** (artifact) | Stockfish Lite | مش متاح (المنصة بتمنع الاتصال بمواقع تانية) → الصق ملف PGN فيه جيمات كتير | متصفح المستخدم |

## بناء الـ installer (من غير ما تنصّب حاجة)
1. ارفع محتوى الفولدر ده على repo في GitHub (بما فيه `.github`).
2. **Actions → Build desktop app → Run workflow**.
3. نزّل الـ installer من **Artifacts** (ويندوز `.exe` / لينكس `.AppImage` / ماك `.dmg`).

## التجربة محليًا
```
npm install
# حط ملف Stockfish في engine/ (stockfish.exe على ويندوز)
npm start
```

## أصواتك والشعار (ملفات في المشروع، مش في الإعدادات)
- **الأصوات:** حط ملفاتك في `app/sounds/` بالأسماء دي بالظبط (بأي امتداد: mp3 / wav / ogg / m4a). اللي مش موجود بيشتغل بدله صوت مدمج:
  `move` · `capture` · `castle` · `check` · `promote` · `checkmate` · `draw` · `stalemate` · `correct` · `wrong`
- **الشعار اللي جنب «حلّل جيمك» وفوق في الهيدر:** `app/assets/logo.png` (شفاف، يفضّل ارتفاع 400px أو أكتر).
- **أيقونة التبويب:** `app/assets/favicon.png` (64×64).
- **أيقونة التطبيق/الـ installer:** `build/icon.png` (512×512).

## الأمان
- سيرفر محلي على `127.0.0.1` فقط + توكن سري مع كل تشغيل + حماية DNS-rebinding/CORS.
- المكتبة مشفّرة AES-256-GCM والمفتاح محمي بنظام التشغيل (safeStorage).
- CSP صارمة (من غير unsafe-inline للسكريبتات)، Electron بـ sandbox + context isolation، والنوافذ/الأذونات محظورة.
- الاستيراد بيتم من مواقع Chess.com وLichess بس، وبأسماء مستخدمين متحقق منها، وصور اللاعبين بتتحمّل وتتخزّن محليًا.

## تراخيص
شوف `NOTICE.md` و`LICENSE` (GPL-3.0). قطع Staunty للاستخدام غير التجاري فقط. «ChessLens» اسم مؤقت.
