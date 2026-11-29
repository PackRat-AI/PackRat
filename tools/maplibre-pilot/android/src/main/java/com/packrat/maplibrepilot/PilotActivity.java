package com.packrat.maplibrepilot;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.maplibre.android.MapLibre;
import org.maplibre.android.camera.CameraPosition;
import org.maplibre.android.geometry.LatLng;
import org.maplibre.android.maps.MapLibreMap;
import org.maplibre.android.maps.MapView;
import org.maplibre.android.maps.Style;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public final class PilotActivity extends Activity {
    private static final String TAG = "PackRatMapLibrePilot";
    private static final String ARCHIVE_NAME = "synthetic.pmtiles";
    private static final String ARCHIVE_PLACEHOLDER = "ARCHIVE_URL_PLACEHOLDER";

    private MapView mapView;
    private boolean night;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        MapLibre.getInstance(this);
        night = state != null && state.getBoolean("night");
        boolean vector = getIntent().getBooleanExtra("vector", false);

        mapView = new MapView(this);
        FrameLayout content = new FrameLayout(this);
        content.addView(mapView, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));

        Button themeButton = new Button(this);
        themeButton.setText(night ? "Use day style" : "Use night style");
        themeButton.setEnabled(false);
        if (vector) {
            themeButton.setVisibility(View.GONE);
        }
        FrameLayout.LayoutParams buttonLayout = new FrameLayout.LayoutParams(
            LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.END
        );
        content.addView(themeButton, buttonLayout);
        TextView attribution = new TextView(this);
        attribution.setText("© OpenStreetMap contributors · ESA WorldCover (CC BY 4.0)");
        attribution.setTextColor(Color.BLACK);
        attribution.setBackgroundColor(Color.WHITE);
        attribution.setVisibility(vector ? View.VISIBLE : View.GONE);
        FrameLayout.LayoutParams attributionLayout = new FrameLayout.LayoutParams(
            LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.END
        );
        content.addView(attribution, attributionLayout);
        content.setOnApplyWindowInsetsListener((view, insets) -> {
            buttonLayout.topMargin = insets.getSystemWindowInsetTop();
            buttonLayout.rightMargin = insets.getSystemWindowInsetRight();
            themeButton.setLayoutParams(buttonLayout);
            attributionLayout.bottomMargin = insets.getSystemWindowInsetBottom();
            attributionLayout.rightMargin = insets.getSystemWindowInsetRight();
            attribution.setLayoutParams(attributionLayout);
            return insets;
        });

        setContentView(content);
        mapView.onCreate(state);
        mapView.addOnDidFailLoadingMapListener(error -> reportFailure("Map failed to load: " + error));
        mapView.getMapAsync(map -> {
            final String archiveUrl;
            try {
                archiveUrl = installArchive(vector ? "boulder.pmtiles" : ARCHIVE_NAME);
            } catch (IOException error) {
                reportFailure("Could not install the bundled archive: " + error.getMessage());
                return;
            }

            if (state == null) {
                map.setCameraPosition(new CameraPosition.Builder()
                    .target(vector ? new LatLng(39.997, -105.306) : new LatLng(40.02, -105.35))
                    .zoom(vector ? 12.1 : 11.2)
                    .build());
            }
            setStyle(map, archiveUrl, vector ? "vector.json" : themedStyleName());
            themeButton.setEnabled(true);
            themeButton.setOnClickListener(view -> {
                night = !night;
                themeButton.setText(night ? "Use day style" : "Use night style");
                setStyle(map, archiveUrl, themedStyleName());
            });
        });
    }

    private String installArchive(String name) throws IOException {
        File archive = new File(getFilesDir(), name);
        try (InputStream source = getAssets().open(name);
             OutputStream target = new FileOutputStream(archive)) {
            copy(source, target);
        }
        return "pmtiles://" + Uri.fromFile(archive);
    }

    private String themedStyleName() {
        return night ? "night.json" : "day.json";
    }

    private void setStyle(MapLibreMap map, String archiveUrl, String styleName) {
        try (InputStream source = getAssets().open(styleName)) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            copy(source, bytes);
            String style = new String(bytes.toByteArray(), StandardCharsets.UTF_8);
            if (!style.contains(ARCHIVE_PLACEHOLDER)) {
                throw new IOException("Missing archive URL token in " + styleName);
            }
            map.setStyle(new Style.Builder().fromJson(style.replace(ARCHIVE_PLACEHOLDER, archiveUrl)),
                loadedStyle -> Log.i(TAG, "Loaded " + styleName + " with " + archiveUrl));
        } catch (IOException error) {
            reportFailure(error.getMessage());
        }
    }

    private static void copy(InputStream source, OutputStream target) throws IOException {
        byte[] buffer = new byte[8192];
        int count;
        while ((count = source.read(buffer)) != -1) {
            target.write(buffer, 0, count);
        }
    }

    private void reportFailure(String message) {
        Log.e(TAG, message);
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    @Override protected void onStart() { super.onStart(); mapView.onStart(); }
    @Override protected void onResume() { super.onResume(); mapView.onResume(); }
    @Override protected void onPause() { mapView.onPause(); super.onPause(); }
    @Override protected void onStop() { mapView.onStop(); super.onStop(); }
    @Override protected void onDestroy() { mapView.onDestroy(); super.onDestroy(); }

    @Override
    public void onLowMemory() {
        super.onLowMemory();
        mapView.onLowMemory();
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        mapView.onSaveInstanceState(state);
        state.putBoolean("night", night);
    }
}
