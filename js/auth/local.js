/* =========================================================
   登入實作：local（不需要登入）
     資料只存在這台電腦的瀏覽器裡，固定一位使用者
   ========================================================= */
AUTH_PROVIDERS.local = {
  requiresLogin: false,
  user: { id: 'local', name: '本機使用者', email: '', role: 'owner' },
  async init(){},
  currentUser(){ return this.user; },
  async login(){ return this.user; },
  async logout(){}
};
