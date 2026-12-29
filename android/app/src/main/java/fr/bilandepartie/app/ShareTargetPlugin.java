package fr.bilandepartie.app;

import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Image envoyée par une autre appli (« Partager » → Bilan de partie). Elle est copiée dans le cache, puis annoncée à la
 * partie web par l'événement « image » : {path}, ou {} si elle n'a pas pu être lue. L'événement attend que la page
 * écoute, pour les partages qui lancent l'appli.
 */
@CapacitorPlugin(name = "ShareTarget")
public class ShareTargetPlugin extends Plugin {

    private static final long MAX_BYTES = 50L * 1024 * 1024;

    /** Un partage à la fois, hors du fil d'affichage : l'image peut venir d'un espace en ligne. */
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    @Override
    public void load() {
        worker.execute(this::clear);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (!Intent.ACTION_SEND.equals(intent.getAction())) return;
        String type = intent.getType();
        if (type == null || !type.startsWith("image/")) return;
        worker.execute(() -> {
            JSObject event = new JSObject();
            try {
                event.put("path", copy(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class)).getAbsolutePath());
            } catch (Exception e) {
                Logger.error(getLogTag(), "Image partagée illisible", e);
            }
            // Même fil que l'inscription des écouteurs : l'événement ne peut pas se perdre entre les deux.
            getBridge().execute(() -> notifyListeners("image", event, true));
        });
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdown();
    }

    private File folder() {
        return new File(getContext().getCacheDir(), "partage");
    }

    /** Seule la dernière image partagée est gardée. */
    private void clear() {
        File[] old = folder().listFiles();
        if (old == null) return;
        for (File f : old) f.delete();
    }

    private File copy(Uri uri) throws IOException {
        // « content » seulement : un chemin « file » pourrait désigner les fichiers privés de l'appli.
        if (uri == null || !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) throw new IOException("Adresse refusée");
        clear();
        File dir = folder();
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Cache indisponible");
        File out = new File(dir, UUID.randomUUID().toString());
        try (InputStream in = getContext().getContentResolver().openInputStream(uri); OutputStream to = new FileOutputStream(out)) {
            if (in == null) throw new IOException("Image introuvable");
            byte[] buffer = new byte[64 * 1024];
            long total = 0;
            for (int n; (n = in.read(buffer)) > 0; ) {
                total += n;
                if (total > MAX_BYTES) throw new IOException("Image trop lourde");
                to.write(buffer, 0, n);
            }
        }
        return out;
    }
}
