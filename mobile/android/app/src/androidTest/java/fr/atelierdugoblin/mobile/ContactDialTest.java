package fr.atelierdugoblin.mobile;
import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.webkit.WebView;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.lang.reflect.Field;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;
/** Intercepts the dial intent, so this test never places a call. */
@RunWith(AndroidJUnit4.class)
public class ContactDialTest {
 @Test public void contactOpensDiallerWithoutCalling() throws Exception {
  Instrumentation inst=InstrumentationRegistry.getInstrumentation();
  AtomicReference<Intent> dial=new AtomicReference<>();
  Instrumentation.ActivityMonitor monitor=new Instrumentation.ActivityMonitor(){
   @Override public Instrumentation.ActivityResult onStartActivity(Intent intent){
    if(Intent.ACTION_DIAL.equals(intent.getAction())){dial.set(intent);return new Instrumentation.ActivityResult(Activity.RESULT_CANCELED,null);}
    return null;
   }
  };
  inst.addMonitor(monitor);
  MainActivity activity=(MainActivity)inst.startActivitySync(new Intent(inst.getTargetContext(),MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
  try {
   Field field=MainActivity.class.getDeclaredField("webView");field.setAccessible(true);WebView web=(WebView)field.get(activity);
   // WebView can suppress external schemes for scripted clicks without a user gesture.
   AtomicReference<Boolean> ready = new AtomicReference<>(false);
   String fixture = "(() => { if (document.readyState !== 'complete' || !document.body || location.protocol !== 'https:') return false;"
       + "let a=document.getElementById('test-dial'); if (!a) { a=document.createElement('a'); a.id='test-dial';"
       + "a.href='tel:0561000000'; a.textContent='Appeler';"
       + "a.style.cssText='position:fixed;inset:0;z-index:2147483647;display:block;background:white'; document.body.append(a); }"
       + "return document.elementFromPoint(innerWidth/2,innerHeight/2)===a; })()";
   for (int attempt = 0; attempt < 150 && !ready.get(); attempt++) {
    inst.runOnMainSync(() -> web.evaluateJavascript(fixture, value -> ready.set("true".equals(value))));
    Thread.sleep(100);
   }
   assertTrue("Telephone link must be visible before tapping", ready.get());
   int[] point = new int[2];
   inst.runOnMainSync(() -> {
    web.getLocationOnScreen(point);
    point[0] += web.getWidth() / 2;
    point[1] += web.getHeight() / 2;
   });
   long down = android.os.SystemClock.uptimeMillis();
   for (int action : new int[]{android.view.MotionEvent.ACTION_DOWN, android.view.MotionEvent.ACTION_UP}) {
    android.view.MotionEvent event = android.view.MotionEvent.obtain(down, android.os.SystemClock.uptimeMillis(), action, point[0], point[1], 0);
    event.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);
    try { inst.sendPointerSync(event); } finally { event.recycle(); }
   }
   for(int i=0;i<100&&dial.get()==null;i++)Thread.sleep(100);
   assertNotNull("Contact must open the native dialler",dial.get());
   assertEquals(Intent.ACTION_DIAL,dial.get().getAction());
   assertEquals("tel:0561000000",dial.get().getDataString());
   String[] permissions=inst.getTargetContext().getPackageManager().getPackageInfo(inst.getTargetContext().getPackageName(),android.content.pm.PackageManager.GET_PERMISSIONS).requestedPermissions;
   if(permissions!=null)for(String permission:permissions)assertNotEquals("android.permission.CALL_PHONE",permission);
  } finally {inst.removeMonitor(monitor);inst.runOnMainSync(activity::finish);}
 }
}
