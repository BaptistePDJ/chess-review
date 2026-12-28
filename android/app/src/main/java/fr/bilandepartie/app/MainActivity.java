package fr.bilandepartie.app;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Appli rouverte depuis les applis récentes : Android redonne l'ancien partage, déjà traité.
        boolean reopened = savedInstanceState != null || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (reopened && Intent.ACTION_SEND.equals(getIntent().getAction())) setIntent(new Intent(Intent.ACTION_MAIN));
        registerPlugin(ShareTargetPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
