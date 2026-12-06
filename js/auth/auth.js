/* =========================================================
   登入：規格＋共用流程
   ---------------------------------------------------------
   其他程式只透過這裡取得「現在是誰」：
     Auth.init()             啟動時呼叫（還原上次的登入狀態）
     Auth.currentUser()      目前使用者 { id, name, email, role }；沒登入回傳 null
     Auth.requiresLogin()    這種登入方式需不需要登入畫面
     Auth.login(email, pw)   登入，成功回傳使用者，失敗丟出錯誤（錯誤訊息會顯示在登入畫面）
     Auth.logout()           登出

   換登入方式：寫一個新的實作（例如 auth/supabase.js），在 config.js 把 auth 改成它的名字。
   每個實作要提供：
     requiresLogin           true／false
     async init()
     currentUser()
     async login(email, password)
     async logout()
   注意：啟動順序是「先登入、再讀資料」。換成資料庫後，讀資料要用登入的身分（決定能讀哪些資料）。
   ========================================================= */
const AUTH_PROVIDERS = {};   // 各實作在自己的檔案裡登記：AUTH_PROVIDERS.local = {...}

const Auth = {
  provider: null,
  async init(){
    this.provider = AUTH_PROVIDERS[CONFIG.auth];
    if(!this.provider) throw new Error('找不到登入方式：' + CONFIG.auth + '（請檢查 config.js）');
    await this.provider.init();
  },
  currentUser(){ return this.provider ? this.provider.currentUser() : null; },
  requiresLogin(){ return !!(this.provider && this.provider.requiresLogin); },
  login(email, password){ return this.provider.login(email, password); },
  logout(){ return this.provider.logout(); }
};
