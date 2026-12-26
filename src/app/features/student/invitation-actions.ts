import { inject, Injectable } from '@angular/core';

import { TeamsRepository } from '../../core/data/teams.repository';
import { SessionService } from '../../core/session/session.service';
import { UiService } from '../../core/ui/ui.service';
import type { Invitation } from '../../domain/models';

/** Accept or decline a team invitation: shared by Accueil and Mon équipe. */
@Injectable({ providedIn: 'root' })
export class InvitationActions {
  private readonly session = inject(SessionService);
  private readonly repo = inject(TeamsRepository);
  private readonly ui = inject(UiService);

  /** `pending` = every invitation still waiting: the others are declined on acceptance. */
  async accept(inv: Invitation, pending: readonly Invitation[]): Promise<void> {
    const eid = this.session.editionId();
    const edition = this.session.edition();
    const me = this.session.me();
    if (!eid || !edition || !me) return;
    const others = pending.length - 1;
    const ok = await this.ui.confirm({
      header: `Rejoindre « ${inv.teamName} » ?`,
      message:
        others > 0
          ? `Vos ${others > 1 ? others + ' autres invitations seront refusées' : 'autre invitation sera refusée'}.`
          : undefined,
      confirmText: 'Rejoindre',
    });
    if (!ok) return;
    await this.ui.busy(
      async () => {
        const team = await this.repo.get(eid, inv.teamId);
        await this.repo.accept(eid, edition, inv, team, me, pending);
      },
      { success: `Bienvenue dans l’équipe « ${inv.teamName} » !` },
    );
  }

  async decline(inv: Invitation): Promise<void> {
    const eid = this.session.editionId();
    if (eid) await this.ui.busy(() => this.repo.decline(eid, inv));
  }
}
