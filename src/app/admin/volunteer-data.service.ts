import { computed, inject, Injectable } from '@angular/core';
import { orderByChild, push, query, ref, serverTimestamp, update } from 'firebase/database';

import { environment } from '../../environments/environment';
import { AuthService } from '../realtime-data/auth.service';
import { DATABASE, listResource, objectResource } from '../realtime-data/firebase';
import {
  byStart,
  emailList,
  roster,
  Shift,
  SignUps,
  volunteerKey,
  VolunteerProfile,
  VolunteerRole,
  volunteersOn,
} from '../shared/volunteering';

/** Someone an Admin puts on a Shift by hand. */
export interface NewVolunteer {
  email: string;
  name: string;
  phone?: string;
}

/**
 * Volunteering data for the admin's Volunteers pages: Roles, Shifts, Sign-ups and profiles, live
 * from the database, and the changes Admins make to them. Provided by VolunteersComponent, so its
 * tabs share one set of listeners.
 */
@Injectable()
export class VolunteerData {
  private db = inject(DATABASE);
  private auth = inject(AuthService);
  private base = `devfest${environment.year}`;

  private ref(path: string) {
    return ref(this.db, `${this.base}/${path}`);
  }

  roles = listResource<VolunteerRole>(
    () => query(this.ref('volunteerRoles'), orderByChild('order')),
    '$key',
  );
  private allShifts = listResource<Shift>(() => this.ref('volunteerShifts'), '$key');
  signUps = objectResource<SignUps>(() => this.ref('volunteerSignups'), { initialValue: {} });
  profiles = listResource<VolunteerProfile>(() => this.ref('volunteerProfiles'), '$key');

  /** Every Shift, in time order. */
  shifts = computed(() => [...this.allShifts()].sort(byStart));

  loaded = computed(
    () =>
      this.roles.loaded() &&
      this.allShifts.loaded() &&
      this.signUps.loaded() &&
      this.profiles.loaded(),
  );
  failed = computed(
    () =>
      this.roles.failed() ||
      this.allShifts.failed() ||
      this.signUps.failed() ||
      this.profiles.failed(),
  );

  private roleNames = computed(
    () => new Map(this.roles().map((role) => [role.$key, role.name] as const)),
  );
  private profilesByKey = computed(
    () => new Map(this.profiles().map((profile) => [profile.$key, profile] as const)),
  );

  roleName(key: string) {
    return this.roleNames().get(key) ?? 'Unknown role';
  }

  profile(key: string): VolunteerProfile {
    return (
      this.profilesByKey().get(key) ?? {
        $key: key,
        email: key.replace(/,/g, '.'),
        name: key.replace(/,/g, '.'),
      }
    );
  }

  /** A Role's Shifts, in time order. */
  shiftsOf(role: string) {
    return this.shifts().filter((shift) => shift.role === role);
  }

  /** The profiles of a Shift's Volunteers, in the order they signed up. */
  volunteersOn(shift: string) {
    return volunteersOn(shift, this.signUps()).map((key) => this.profile(key));
  }

  /** How many Volunteers are on a Shift. */
  filled(shift: string) {
    return Object.keys(this.signUps()[shift] ?? {}).length;
  }

  /** Emails of everyone on these Shifts, ready to paste into a message. */
  emailsOn(shifts: Shift[]) {
    return emailList(shifts.flatMap((shift) => this.volunteersOn(shift.$key).map((v) => v.email)));
  }

  /** Everyone on at least one Shift, by name. */
  roster = computed(() => roster(this.profiles(), this.shifts(), this.signUps()));

  /** Every Volunteer's email, ready to paste into a message. */
  allEmails = computed(() => emailList(this.roster().map((entry) => entry.email)));

  /** Adds a Role at the end of the list, or saves changes to one. */
  async saveRole(role: VolunteerRole) {
    const fields = { name: role.name.trim(), description: role.description?.trim() || null };
    if (role.$key) {
      await update(this.ref(`volunteerRoles/${role.$key}`), fields);
    } else {
      const order = Math.max(-1, ...this.roles().map((r) => r.order ?? 0)) + 1;
      await update(push(this.ref('volunteerRoles')), { ...fields, order });
    }
  }

  /** Deletes a Role with its Shifts and their Sign-ups, all at once. */
  async deleteRole(key: string) {
    const updates: Record<string, null> = { [`volunteerRoles/${key}`]: null };
    for (const shift of this.shiftsOf(key)) {
      updates[`volunteerShifts/${shift.$key}`] = null;
      updates[`volunteerSignups/${shift.$key}`] = null;
    }
    await update(ref(this.db, this.base), updates);
  }

  /** Adds a Shift, or saves changes to one. Nobody on it is removed. */
  async saveShift({ $key, role, start, end, needed }: Shift) {
    const fields = { role, start, end, needed };
    await update(
      $key ? this.ref(`volunteerShifts/${$key}`) : push(this.ref('volunteerShifts')),
      fields,
    );
  }

  /** Deletes a Shift and its Sign-ups. */
  async deleteShift(key: string) {
    await update(ref(this.db, this.base), {
      [`volunteerShifts/${key}`]: null,
      [`volunteerSignups/${key}`]: null,
    });
  }

  /**
   * Puts someone on a Shift. Their profile is created, or its name and phone updated, from what the
   * Admin entered; a note the Volunteer left is kept.
   */
  async addVolunteer(shift: string, { email, name, phone }: NewVolunteer) {
    const key = volunteerKey(email);
    const existing = this.profilesByKey().get(key);
    await update(ref(this.db, this.base), {
      [`volunteerProfiles/${key}/email`]: existing?.email ?? email.trim(),
      [`volunteerProfiles/${key}/name`]: name.trim(),
      [`volunteerProfiles/${key}/phone`]: phone?.trim() || null,
      [`volunteerSignups/${shift}/${key}`]: {
        signedUpAt: serverTimestamp(),
        addedBy: this.auth.email() ?? null,
      },
    });
  }

  /** Takes someone off a Shift. Their profile stays, so adding them again is quick. */
  async removeVolunteer(shift: string, volunteer: string) {
    await update(ref(this.db, this.base), { [`volunteerSignups/${shift}/${volunteer}`]: null });
  }
}
