import { inject, Injectable, signal } from '@angular/core';
import { objectResource } from '../realtime-data/firebase';
import { DataService, Session, Speaker, SpeakerResponse } from '../shared/data.service';

type Kind = 'speakers' | 'schedule';

/**
 * The Publish buttons on the admin's Speakers and Sessions pages. Publishing shows on the site right
 * away, so the last one can be undone, and it asks first when it would give away an acceptance that
 * hasn't been emailed yet.
 */
@Injectable()
export class PublishingService {
  private ds = inject(DataService);

  /** By session, then speaker, for sessions that came from an accepted Proposal. */
  private responses = objectResource<Record<string, Record<string, SpeakerResponse>>>(
    () => this.ds.ref('speakerResponses'),
    { initialValue: {} },
  );

  /** The key being saved. */
  busy = signal<string | undefined>(undefined);
  error = signal('');
  /** What was published last, for Undo. */
  last = signal<{ kind: Kind; key: string; name: string } | undefined>(undefined);

  async publish(kind: Kind, item: Speaker | Session) {
    const name = ('name' in item ? item.name : (item as Session).title) || 'Untitled';
    if (
      this.untold(kind, item.$key) &&
      !confirm(
        `The decision email for "${name}" hasn't gone out, so publishing now would tell them they're accepted. Publish anyway?`,
      )
    ) {
      return;
    }
    if (await this.save(kind, item.$key, true)) this.last.set({ kind, key: item.$key, name });
  }

  async undo() {
    const last = this.last();
    if (last && (await this.save(last.kind, last.key, false))) this.last.set(undefined);
  }

  /** Whether it came from an accepted Proposal whose people haven't been emailed. */
  private untold(kind: Kind, key: string) {
    const responses = this.responses() ?? {};
    const waiting =
      kind === 'schedule'
        ? Object.values(responses[key] ?? {})
        : Object.values(responses).flatMap((speakers) => speakers[key] ?? []);
    return waiting.some((response) => !response.notifiedAt);
  }

  private async save(kind: Kind, key: string, published: boolean) {
    if (this.busy()) return false;
    this.busy.set(key);
    this.error.set('');
    try {
      await this.ds.save(kind, { $key: key, published });
      return true;
    } catch (error) {
      console.error('Error publishing', error);
      this.error.set(`Couldn't save: ${error.message ?? error}`);
      return false;
    } finally {
      this.busy.set(undefined);
    }
  }
}
