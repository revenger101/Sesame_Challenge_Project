import { inject, Injectable } from '@angular/core';

import { ScheduleRepository } from '../core/data/schedule.repository';
import { SessionService } from '../core/session/session.service';
import { UiService } from '../core/ui/ui.service';
import type { Booking, Slot } from '../domain/models';

import { formatDate } from './format';

/**
 * Dialog-driven actions on slots and meetings, shared by the expert page and
 * the coordinator's slot page (rule 5: only the expert or staff change them).
 */
@Injectable({ providedIn: 'root' })
export class BookingActions {
  private readonly repo = inject(ScheduleRepository);
  private readonly session = inject(SessionService);
  private readonly ui = inject(UiService);

  private eid(): string {
    const eid = this.session.editionId();
    if (!eid) throw new Error('Aucune édition');
    return eid;
  }

  async cancel(booking: Booking): Promise<void> {
    const reason = await this.ui.prompt({
      header: 'Annuler le rendez-vous',
      message: `${booking.teamName} — ${formatDate(booking.start, 'range', booking.end)}. Motif communiqué à l’équipe :`,
      required: true,
      multiline: true,
    });
    if (reason === null) return;
    await this.ui.busy(() => this.repo.cancelBooking(this.eid(), booking, reason), {
      success: 'Rendez-vous annulé, l’équipe est notifiée.',
    });
  }

  /** Moves a meeting to another free, future slot of the same expert. */
  async move(booking: Booking, allSlots: readonly Slot[]): Promise<void> {
    const now = Date.now();
    const targets = allSlots
      .filter(
        (s) => s.expertEmail === booking.expertEmail && !s.booked && s.start.getTime() > now && s.id !== booking.slotId,
      )
      .sort((a, b) => a.start.getTime() - b.start.getTime());
    if (targets.length === 0) {
      void this.ui.toast('Aucun autre créneau libre : créez d’abord un créneau.', 'warning');
      return;
    }
    const slotId = await this.ui.choose({
      header: 'Déplacer vers',
      choices: targets.map((s) => ({
        value: s.id,
        label: `${formatDate(s.start, 'range', s.end)}${s.location ? ' · ' + s.location : ''}`,
      })),
    });
    if (!slotId) return;
    const reason = await this.ui.prompt({
      header: 'Motif du déplacement',
      message: 'Communiqué à l’équipe (facultatif).',
      multiline: true,
    });
    if (reason === null) return;
    await this.ui.busy(() => this.repo.moveBooking(this.eid(), booking, slotId, reason), {
      success: 'Rendez-vous déplacé, l’équipe est notifiée.',
    });
  }

  async editLocation(slot: Slot): Promise<void> {
    const location = await this.ui.prompt({ header: 'Lieu du créneau', value: slot.location });
    if (location !== null && location !== slot.location)
      await this.ui.busy(() => this.repo.updateSlotLocation(this.eid(), slot, location));
  }

  async deleteFree(slots: readonly Slot[]): Promise<void> {
    const free = slots.filter((s) => !s.booked);
    if (free.length === 0) return;
    const ok = await this.ui.confirm({
      header: free.length > 1 ? `Supprimer ${free.length} créneaux libres ?` : 'Supprimer ce créneau ?',
      message: 'Les créneaux réservés ne sont jamais supprimés : annulez d’abord le rendez-vous.',
      confirmText: 'Supprimer',
      destructive: true,
    });
    if (ok) await this.ui.busy(() => this.repo.deleteFreeSlots(this.eid(), free));
  }
}
