package com.pulse.app;

import android.os.Bundle;
import android.util.Log;
import android.webkit.WebSettings;
import com.getcapacitor.BridgeActivity;
import com.pulse.app.NotificationChannelSetupPlugin;
import com.pulse.app.TokenFlushPlugin;
import com.pulse.app.plugins.InAppUpdaterPlugin;
import java.lang.reflect.Method;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "MainActivity";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(InAppUpdaterPlugin.class);
        registerPlugin(TokenFlushPlugin.class);
        registerPlugin(NotificationChannelSetupPlugin.class);
        registerPlugin(TvDetectorPlugin.class);
        super.onCreate(savedInstanceState);
        disableSpatialNavigation();
    }

    // ТЗ-276: единственный движок D-pad навигации на Android TV — наш JS-движок
    // (ТЗ-272/ТЗ-273, src/hooks/useSpatialNavigation.ts). На Google TV WebView
    // скрытый setSpatialNavigationEnabled активен и двигает фокус сам — вместе
    // с JS-движком одно нажатие пульта давало два перехода. Явно выключаем
    // нативный SpatNav; на WebView без этого метода вызов — no-op.
    private void disableSpatialNavigation() {
        try {
            WebSettings settings = getBridge().getWebView().getSettings();
            Method m = WebSettings.class.getMethod("setSpatialNavigationEnabled", boolean.class);
            m.invoke(settings, false);
            Log.i(TAG, "Spatial navigation explicitly disabled (JS engine is authoritative)");
        } catch (NoSuchMethodException e) {
            Log.w(TAG, "setSpatialNavigationEnabled not available on this WebView", e);
        } catch (Exception e) {
            Log.w(TAG, "Failed to disable spatial navigation", e);
        }
    }
}
