#include <jni.h>
#include <espeak-ng/speak_lib.h>
#include <string>
#include <mutex>
static std::mutex lock;
extern "C" JNIEXPORT jint JNICALL Java_expo_modules_hiraiavoice_Phones_initializePhones(JNIEnv* e,jclass,jstring path) {
 std::lock_guard<std::mutex> guard(lock);
 const char* p=e->GetStringUTFChars(path,nullptr);
 int r=espeak_Initialize(AUDIO_OUTPUT_SYNCHRONOUS,0,p,0);
 e->ReleaseStringUTFChars(path,p);return r;
}
// UTF-8 byte arrays avoid JNI Modified UTF-8 corruption of non-BMP input.
extern "C" JNIEXPORT jbyteArray JNICALL Java_expo_modules_hiraiavoice_Phones_nativePhones(JNIEnv* e,jclass,jbyteArray input) {
 std::lock_guard<std::mutex> guard(lock);
 int n=e->GetArrayLength(input);std::string text(n,'\0');e->GetByteArrayRegion(input,0,n,(jbyte*)text.data());
 if(espeak_SetVoiceByName("en-us")!=EE_OK){e->ThrowNew(e->FindClass("java/lang/IllegalStateException"),"en-us voice unavailable");return nullptr;}
 const char* cursor=text.c_str(); std::string out;
 while(cursor){int t=0; const char* p=espeak_TextToPhonemesWithTerminator((const void**)&cursor,espeakCHARS_UTF8,espeakPHONEMES_IPA,&t);t&=0xfffff;
  // wire: tab-separated clause phonemes / punctuation / sentence flag.
  char punct=0;
  if(t==(40|0x80000))punct='.';else if(t==(40|0x2000|0x80000))punct='?';else if(t==(45|0x3000|0x80000))punct='!';else if(t==(20|0x1000|0x40000))punct=',';else if(t==(30|0x40000))punct=':';else if(t==(30|0x1000|0x40000))punct=';';
  out+=p?p:"";out+='\t';if(punct)out+=punct;out+='\t';out+=((t&0x80000)==0x80000)?"1\n":"0\n";
 }
 jbyteArray r=e->NewByteArray(out.size());e->SetByteArrayRegion(r,0,out.size(),(const jbyte*)out.data());return r;
}
