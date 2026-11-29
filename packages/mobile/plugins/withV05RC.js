const {withAppBuildGradle,withDangerousMod}=require('expo/config-plugins');
const fs=require('fs'),path=require('path');
module.exports=config=>{
 if(process.env.HIRAIA_V05_RC!=='1')return config;
 config=withAppBuildGradle(config,c=>{
  if(process.env.HIRAIA_V05_FINAL==='1')c.modResults.contents=c.modResults.contents.replace(/\s*applicationIdSuffix ["']\.v05rc["']/g,'');
  if(process.env.HIRAIA_V05_FINAL!=='1')c.modResults.contents=c.modResults.contents.replace(/applicationId ['"]com.hiraia.app['"]/,'applicationId "com.hiraia.app"\n        applicationIdSuffix ".v05rc"');
  c.modResults.contents += '\nandroid.buildTypes.release.debuggable = '+(process.env.HIRAIA_V05_FINAL==='1'?'false':'true')+'\n';
  return c;
 });
 return withDangerousMod(config,['android',async c=>{
  const p=path.join(c.modRequest.projectRoot,'android/app/proguard-rules.pro');
  fs.appendFileSync(p,'\n-keep class expo.modules.hiraiavoice.** { *; }\n');return c;
 }]);
};
