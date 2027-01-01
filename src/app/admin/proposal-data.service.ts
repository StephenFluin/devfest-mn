import { computed, inject, Injectable } from '@angular/core';

import { environment } from '../../environments/environment';
import { AuthService } from '../realtime-data/auth.service';
import { objectResource } from '../realtime-data/firebase';
import { DataService, SpeakerResponse } from '../shared/data.service';
import {
  Outcome,
  ProposalRow,
  proposalRows,
  Submitter,
  SubmitterDecisions,
} from '../shared/proposals';

/** One person's decision emails, as /api/admin/proposal-emails answers. */
export interface ProposalEmails {
  submitterKey: string;
  name: string;
  emails: { to: string; cc?: string[]; subject: string; text: string }[];
  version: string;
  waiting?: string;
}

/** Live Proposals and Decisions, shared by the admin's proposal pages. Provided by each page. */
@Injectable()
export class ProposalData {
  private ds = inject(DataService);
  private auth = inject(AuthService);

  submitters = objectResource<Record<string, Submitter>>(() => this.ds.ref('proposals'), {
    initialValue: {},
  });
  decisions = objectResource<Record<string, SubmitterDecisions>>(
    () => this.ds.ref('proposalDecisions'),
    { initialValue: {} },
  );
  /** By session, then speaker. */
  responses = objectResource<Record<string, Record<string, SpeakerResponse>>>(
    () => this.ds.ref('speakerResponses'),
    { initialValue: {} },
  );

  loaded = computed(() => this.submitters.loaded() && this.decisions.loaded());
  failed = computed(() => this.submitters.failed() || this.decisions.failed());
  rows = computed(() => proposalRows(this.submitters(), this.decisions()));

  /** Saves a final Decision, or moves the Proposal back to undecided. */
  async decide(row: ProposalRow, decision: Outcome | null) {
    const { madeSpeakers } = await this.request<{ madeSpeakers: string[] }>(
      'POST',
      `/api/admin/proposals/${encodeURIComponent(row.submitterKey)}/${row.key}/decision`,
      {
        decision,
        proposalUpdatedAt: row.proposal.updatedAt,
        decidedAt: row.decision?.at ?? null,
      },
    );
    // Before the year's Eventbrite event exists there's nothing to make a code for. Saving the
    // speaker later makes it.
    if (environment.eventbriteEventId) {
      for (const speaker of madeSpeakers) await this.ds.ensureSpeakerPromoCode(speaker);
    }
  }

  emails() {
    return this.request<ProposalEmails[]>('GET', '/api/admin/proposal-emails');
  }

  sendEmails({ submitterKey, version }: ProposalEmails) {
    return this.request('POST', `/api/admin/proposal-emails/${encodeURIComponent(submitterKey)}`, {
      version,
    });
  }

  private async request<T>(method: string, url: string, body?: object): Promise<T> {
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${await this.auth.idToken()}`,
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error ?? `That didn't work (${response.status})`);
    return result;
  }
}
