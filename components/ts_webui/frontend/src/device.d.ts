declare function t(key:string, params?:Record<string,string|number>):string
declare const i18n:{isReady():boolean,getLanguage():string,getSupportedLanguages():Record<string,{name:string}>}
declare function toggleTheme():void
declare const api:{
  token:string|null
  login(name:string,password:string):Promise<{code:number,data:{password_changed:boolean}}>
  isLoggedIn():boolean
  isRoot():boolean
}
