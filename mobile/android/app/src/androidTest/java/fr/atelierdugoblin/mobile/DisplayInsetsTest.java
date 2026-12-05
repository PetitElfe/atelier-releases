package fr.atelierdugoblin.mobile;
import android.app.Instrumentation;
import android.content.Intent;
import android.graphics.Bitmap;
import android.os.Build;
import android.view.WindowInsets;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.io.File;
import java.io.FileOutputStream;
import java.lang.reflect.Field;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;
/** Real WebView geometry and keyboard; operates only on the emulator's fixture. */
@RunWith(AndroidJUnit4.class)
public class DisplayInsetsTest {
 private String js(Instrumentation inst,WebView web,String script)throws Exception{
  CountDownLatch latch=new CountDownLatch(1);AtomicReference<String> value=new AtomicReference<>();
  inst.runOnMainSync(()->web.evaluateJavascript(script,v->{value.set(v);latch.countDown();}));
  assertTrue("WebView replied",latch.await(10,TimeUnit.SECONDS));return value.get();
 }
 @Test public void headerAndKeyboardStayInsideUsableFrame()throws Exception{
  Instrumentation inst=InstrumentationRegistry.getInstrumentation();
  MainActivity activity=(MainActivity)inst.startActivitySync(new Intent(inst.getTargetContext(),MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
  try{
   Field field=MainActivity.class.getDeclaredField("webView");field.setAccessible(true);WebView web=(WebView)field.get(activity);
   for(int i=0;i<100&&!"true".equals(js(inst,web,"!!window.MobileChrome"));i++)Thread.sleep(100);
   assertEquals("true",js(inst,web,"!!window.MobileChrome"));
   for(String theme:new String[]{"dark","classic"}){
    js(inst,web,"applyTheme('"+theme+"');state.page='tasks';render();scrollTo(0,0)");Thread.sleep(300);
    JSONObject geometry=new JSONObject(js(inst,web,"(()=>{const b=s=>document.querySelector(s).getBoundingClientRect(),m=b('#menu'),h=b('#home'),g=b('#quickSettings'),bar=b('body>header');return {apart:m.right<=h.left&&h.right<=g.left,contained:Math.min(m.top,h.top,g.top)>=bar.top&&Math.max(m.bottom,h.bottom,g.bottom)<=bar.bottom+1,fit:document.documentElement.scrollWidth<=innerWidth+1}})()"));
    assertTrue("Header controls do not touch in "+theme,geometry.getBoolean("apart"));assertTrue("Header fits its bar",geometry.getBoolean("contained"));assertTrue("Page fits",geometry.getBoolean("fit"));
   }
   js(inst,web,"state.page='jdr';render();document.querySelector('#content textarea').focus()");
   inst.runOnMainSync(()->{web.requestFocus();((InputMethodManager)activity.getSystemService(android.content.Context.INPUT_METHOD_SERVICE)).showSoftInput(web,InputMethodManager.SHOW_IMPLICIT);});
   if(Build.VERSION.SDK_INT>=30){
    for(int i=0;i<60;i++){AtomicReference<Boolean> shown=new AtomicReference<>(false);inst.runOnMainSync(()->{WindowInsets insets=web.getRootWindowInsets();shown.set(insets!=null&&insets.isVisible(WindowInsets.Type.ime()));});if(shown.get())break;Thread.sleep(100);}
    inst.runOnMainSync(()->{WindowInsets insets=web.getRootWindowInsets();assertNotNull(insets);assertTrue("Keyboard really opened",insets.isVisible(WindowInsets.Type.ime()));int keyboard=insets.getInsets(WindowInsets.Type.ime()).bottom;int[] location=new int[2];web.getLocationOnScreen(location);int bottom=location[1]+web.getHeight();assertTrue("WebView stays above keyboard",bottom<=activity.getWindow().getDecorView().getHeight()-keyboard+2);});
   }
   Bitmap shot=inst.getUiAutomation().takeScreenshot();File output=new File(activity.getExternalFilesDir(null),"display-keyboard.png");try(FileOutputStream stream=new FileOutputStream(output)){shot.compress(Bitmap.CompressFormat.PNG,100,stream);}shot.recycle();
   inst.runOnMainSync(()->((InputMethodManager)activity.getSystemService(android.content.Context.INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(web.getWindowToken(),0));
  }finally{inst.runOnMainSync(activity::finish);}
 }
}
