# Page Repeat

Anki jaisa spaced repetition, lekin flashcards ki jagah **kitaab ke pages** par. File daalo, kuch pages padho, aur wahi pages tay kiye hue dino par wapas aate hain.

Supported files: **PDF, EPUB, Word (.docx), HTML, TXT**

## Kaise use karein

1. **Add File** se file daalo (ya drag & drop karo). Har file ek deck banti hai.
2. Deck kholo, **Start Reading** dabao aur padho. App khud note karta hai ki kaunse pages padhe.
3. **Add to revision** dabao, ya wapas jao to app khud poochega. Pages `1-4` pehle se bhare milenge.
4. Jis din pages due hon, deck list mein **Due** ka number dikhega. **Study All Due** dabao, pages padho, phir button chuno:

| Button | Kya hota hai |
|---|---|
| Again | Aaj hi dobara aayega, phir step 1 se shuru |
| Hard | Wahi gap dobara |
| Good | Agla step |
| Easy | Ek step chhodkar aage |

Keyboard: `←` `→` page badlo, `Space` scroll/next, `1`-`4` answer, `Ctrl+Z` undo.

## Steps badalna

Default steps: `1d 3d 7d 1mo`. **Settings → Repetition steps** mein kuch bhi likho, jaise `1d 2d 5d 2w 1mo 3mo`. Neeche asli tareekhein dikhti hain. Har gap pichhli revision ke din se gina jaata hai.

Aakhri step ke baad teen option hain: wahi gap repeat, gap badhate jao, ya khatam. Kisi ek deck ke alag steps ke liye uske saamne ⚙ dabao.

## Data kahan rehta hai

Kitaabein aur progress **sirf aapke browser mein** save hote hain; is repo mein ya kisi server par nahi jaate. Isliye:

- Browser ka site data clear kiya to sab mit jaayega. **Settings → Save backup** samay-samay par lo.
- Phone aur laptop apne aap sync nahi hote. Backup file se data doosre device par le jao.

## Seemayein

- Purani `.doc` files nahi chaltin; `.docx` mein save karo. DRM wali EPUB aur password wali PDF bhi nahi.
- EPUB, Word, HTML mein page lagbhag 1500 letters ka hota hai, taaki page number har screen par same rahe. Ye Settings mein badal sakte ho.
- HTML ke scripts nahi chalte, aur alag folder mein rakhi images nahi dikhtin.

## GitHub Pages par chalana

Repo ke **Settings → Pages** mein *Deploy from a branch* → `main` → `/ (root)` chuno. App `https://<username>.github.io/<repo>/` par khulega. Phone par browser menu se *Add to Home screen* karo to app ki tarah offline bhi chalega.

## Development

Koi build step nahi hai.

```
npm start   # http://localhost:8000
npm test    # scheduler tests
```

`js/scheduler.js` scheduling, `js/importers.js` file parsing, `js/paginate.js` page banana, `js/db.js` storage, `js/app.js` screens. Third-party libraries `vendor/` mein hain, unke versions `vendor/VERSIONS.md` mein.
