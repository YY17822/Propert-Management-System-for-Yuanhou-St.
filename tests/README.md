# 測試

需要 Node.js。第一次先在專案資料夾安裝 jsdom：
```
npm install jsdom@24
```
測試會在本機架一個小網站開頁面（用 file:// 開的話，瀏覽器環境沒有 localStorage）。

## equivalence.test.js：兩個版本行為是否完全相同
重構（分檔、改儲存層等「不該改變行為」的修改）前後使用。
對兩個版本執行同一串 86 步操作（放入／移出房客、換房、取消入住、收款、退押金、
調整單價與房租、改初始度數、續住、各分頁、各視窗…），每一步比對資料、畫面、跳出的提示文字。
```
git worktree add ../舊版 <舊的 commit>        # 或把舊版資料夾另外放一份
node tests/equivalence.test.js ../舊版/index.html index.html
```
結果應為「不同 0 步｜JS 錯誤 舊 0、新 0」。（版本號不同時，最後的 ver 欄位會不同，屬正常）

## storage.test.js：儲存層
```
node tests/storage.test.js index.html ../舊版/index.html
```
檢查：存檔後重新開啟資料與畫面相同、舊格式（整包 suiteDemo2）自動轉成資料表、
收一筆款／刪一筆收款／抄一次表／改房客電話時只寫入那一筆、上傳檔案透過 Files。
第二個參數是「整包儲存」時期的舊版（第 2 步，commit d083740）。

## auth.test.js：登入流程
```
node tests/auth.test.js
```
自動建一份暫存複本，換成「需要登入」的假登入方式，檢查：登入畫面、密碼錯誤、按 Enter 登入、
右上角顯示使用者、登出後回到登入畫面、再登入資料還在。（不會動到專案的 config.js）
