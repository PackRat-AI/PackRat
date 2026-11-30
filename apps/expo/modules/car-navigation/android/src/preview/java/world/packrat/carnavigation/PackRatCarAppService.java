package world.packrat.carnavigation;

import android.content.Intent;
import androidx.annotation.NonNull;
import androidx.car.app.CarAppService;
import androidx.car.app.CarContext;
import androidx.car.app.Screen;
import androidx.car.app.Session;
import androidx.car.app.model.MessageTemplate;
import androidx.car.app.model.Template;
import androidx.car.app.validation.HostValidator;

public final class PackRatCarAppService extends CarAppService {
  @NonNull
  @Override
  public HostValidator createHostValidator() {
    return new HostValidator.Builder(this)
        .addAllowedHosts(androidx.car.app.R.array.hosts_allowlist_sample)
        .build();
  }

  @NonNull
  @Override
  public Session onCreateSession() {
    return new Session() {
      @NonNull
      @Override
      public Screen onCreateScreen(@NonNull Intent intent) {
        return new ConnectionScreen(getCarContext());
      }
    };
  }

  private static final class ConnectionScreen extends Screen {
    ConnectionScreen(CarContext carContext) {
      super(carContext);
    }

    @NonNull
    @Override
    public Template onGetTemplate() {
      CarContext carContext = getCarContext();
      return new MessageTemplate.Builder(carContext.getString(R.string.packrat_car_preview_connected))
          .setTitle(carContext.getString(R.string.packrat_car_preview_title))
          .build();
    }
  }
}
