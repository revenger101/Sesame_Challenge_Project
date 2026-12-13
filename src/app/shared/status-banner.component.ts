import { Component, inject } from '@angular/core';
import { IonIcon } from '@ionic/angular';

import { SessionService } from '../core/session/session.service';
import { ConnectivityService } from '../core/ui/connectivity.service';

/**
 * Banners shown under every page toolbar: offline mode, archived (read-only)
 * edition, admin viewing an edition that is not the active one.
 */
@Component({
  selector: 'app-status-banner',
  imports: [IonIcon],
  host: { class: 'display-contents' },
  template: `
    @if (!connectivity.online()) {
      <div class="banner banner--warning">
        <ion-icon name="cloud-offline-outline" aria-hidden="true" />
        Hors ligne : vos modifications seront synchronisées au retour du réseau.
      </div>
    }
    @if (session.edition()?.archived) {
      <div class="banner banner--danger">
        <ion-icon name="archive-outline" aria-hidden="true" />
        Édition archivée{{ session.isAdmin() ? '' : ' : consultation seule' }}.
      </div>
    } @else if (session.isAdmin() && session.editionId() && !session.isViewingActive()) {
      <div class="banner banner--info">
        <ion-icon name="information-circle-outline" aria-hidden="true" />
        Vous consultez « {{ session.edition()?.name }} », qui n’est pas l’édition active.
      </div>
    }
  `,
})
export class StatusBannerComponent {
  protected readonly session = inject(SessionService);
  protected readonly connectivity = inject(ConnectivityService);
}
