/* =========================================================
   設定：資料存在哪裡
     'local'    瀏覽器（localStorage＋IndexedDB），目前使用
     'supabase' 之後接資料庫時改這裡（要先寫好 js/storage/supabase.js 並在 index.html 載入）
   設定：登入方式
     'local'    不需要登入（固定一位本機使用者），目前使用
     'supabase' 之後改這裡（要先寫好 js/auth/supabase.js 並在 index.html 載入）
   ========================================================= */
const CONFIG = {
  storage: 'local',
  auth: 'local'
};
