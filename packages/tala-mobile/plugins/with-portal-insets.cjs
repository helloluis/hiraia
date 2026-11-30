const { withMainActivity } = require('expo/config-plugins');

// MainActivity owns the React Native surface. OfflineActivity handles its own WebView insets.
module.exports = (config) =>
  withMainActivity(config, (mod) => {
    const activity = mod.modResults;
    const anchor = 'super.onCreate(null)';
    if (activity.contents.includes('val portalContent')) return mod;
    if (activity.language !== 'kt' || !activity.contents.includes(anchor))
      throw Error('Unexpected Tala MainActivity template');
    activity.contents = activity.contents.replace(
      anchor,
      anchor +
        `
    androidx.core.view.WindowCompat.setDecorFitsSystemWindows(window, false)
    val portalContent = findViewById<android.view.View>(android.R.id.content)
    val bars = androidx.core.view.WindowInsetsCompat.Type.systemBars() or androidx.core.view.WindowInsetsCompat.Type.displayCutout()
    val keyboard = androidx.core.view.WindowInsetsCompat.Type.ime()
    androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(portalContent) { view, insets ->
      val safe = insets.getInsets(bars or keyboard)
      view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
      androidx.core.view.WindowInsetsCompat.Builder(insets)
        .setInsets(bars or keyboard, androidx.core.graphics.Insets.NONE).build()
    }
    androidx.core.view.WindowCompat.getInsetsController(window, portalContent).apply {
      isAppearanceLightStatusBars = true
      isAppearanceLightNavigationBars = true
    }
    androidx.core.view.ViewCompat.requestApplyInsets(portalContent)
  `
    );
    return mod;
  });
