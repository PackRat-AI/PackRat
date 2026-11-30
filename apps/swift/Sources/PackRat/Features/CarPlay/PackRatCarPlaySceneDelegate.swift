#if os(iOS)
import CarPlay
import MapLibre
import OSLog
import UIKit

/// Register the scene only in a configuration provisioned for CarPlay navigation.
@MainActor
final class PackRatCarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate {
    private let logger = Logger(subsystem: "com.andrewbierman.packrat", category: "CarPlay")

    func templateApplicationScene(
        _ templateApplicationScene: CPTemplateApplicationScene,
        didConnect interfaceController: CPInterfaceController,
        to window: CPWindow
    ) {
        let mapController = CarPlayMapViewController()
        window.rootViewController = mapController

        let template = CPMapTemplate()
        let libraryButton = CPBarButton(title: String(localized: "Offline Maps")) { [weak self, weak interfaceController, weak mapController] _ in
            guard let self, let interfaceController, let mapController else { return }
            self.showMapLibrary(on: interfaceController, mapController: mapController)
        }
        template.trailingNavigationBarButtons = [libraryButton]
        interfaceController.setRootTemplate(template, animated: false) { [logger] succeeded, error in
            if !succeeded {
                logger.error("Unable to set CarPlay root template: \(String(describing: error), privacy: .private)")
            }
        }
    }

    func templateApplicationScene(
        _ templateApplicationScene: CPTemplateApplicationScene,
        didDisconnect interfaceController: CPInterfaceController,
        from window: CPWindow
    ) {
        window.rootViewController = nil
    }

    private func showMapLibrary(
        on interfaceController: CPInterfaceController,
        mapController: CarPlayMapViewController
    ) {
        let maps: [InstalledPortableMap]
        do {
            maps = try PortableMapArchive.installedMaps()
        } catch {
            logger.error("Unable to open CarPlay map library: \(error.localizedDescription, privacy: .private)")
            showMessage(String(localized: "Offline maps are unavailable."), on: interfaceController)
            return
        }
        guard !maps.isEmpty else {
            showMessage(String(localized: "Add an offline map in PackRat on your phone when parked."), on: interfaceController)
            return
        }

        let items = maps.prefix(CPListTemplate.maximumItemCount).map { map in
            let item = CPListItem(text: map.name, detailText: nil)
            item.handler = { [weak self, weak mapController, weak interfaceController] _, completion in
                defer { completion() }
                guard let self, let mapController, let interfaceController else { return }
                do {
                    try mapController.show(map)
                    interfaceController.popTemplate(animated: true, completion: nil)
                } catch {
                    self.logger.error("Unable to load CarPlay map: \(error.localizedDescription, privacy: .private)")
                    self.showMessage(String(localized: "This offline map could not be opened."), on: interfaceController)
                }
            }
            return item
        }
        let list = CPListTemplate(title: String(localized: "Offline Maps"), sections: [CPListSection(items: items)])
        interfaceController.pushTemplate(list, animated: true, completion: nil)
    }

    private func showMessage(_ message: String, on interfaceController: CPInterfaceController) {
        let action = CPAlertAction(title: String(localized: "OK"), style: .default) { [weak interfaceController] _ in
            interfaceController?.dismissTemplate(animated: true, completion: nil)
        }
        interfaceController.presentTemplate(
            CPAlertTemplate(titleVariants: [message], actions: [action]),
            animated: true,
            completion: nil
        )
    }
}

@MainActor
private final class CarPlayMapViewController: UIViewController {
    func show(_ map: InstalledPortableMap) throws {
        let style = try PortableMapArchive.styleJSON(for: map)
        let mapView = MLNMapView(frame: view.bounds, styleJSON: style)
        mapView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        mapView.setCenter(
            CLLocationCoordinate2D(latitude: map.latitude, longitude: map.longitude),
            zoomLevel: map.zoom,
            animated: false
        )
        view.subviews.forEach { $0.removeFromSuperview() }
        view.addSubview(mapView)
    }
}
#endif
