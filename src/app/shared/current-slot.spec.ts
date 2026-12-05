import { environment } from '../../environments/environment';
import { currentSlot } from './current-slot';
import { eventUtcOffset } from './event-data';

const day = environment.eventDate;
const at = (time: string) => Date.parse(`${day}T${time}:00${eventUtcOffset}`);
const slots = [
  `${day}T09:00:00${eventUtcOffset}`,
  `${day}T10:10:00${eventUtcOffset}`,
  `${day}T13:20:00${eventUtcOffset}`,
  `${day}T14:30:00${eventUtcOffset}`,
];

describe('currentSlot', () => {
  it('is the latest slot that has started', () => {
    expect(currentSlot(slots, at('13:33'))).toBe(slots[2]);
    expect(currentSlot(slots, at('13:20'))).toBe(slots[2]);
    expect(currentSlot(slots, at('10:00'))).toBe(slots[0]);
  });

  it('stays on the last slot after it starts', () => {
    expect(currentSlot(slots, at('17:00'))).toBe(slots[3]);
  });

  it("doesn't depend on the order of the start times", () => {
    expect(currentSlot([...slots].reverse(), at('13:33'))).toBe(slots[2]);
  });

  it('is undefined before the first session starts', () => {
    expect(currentSlot(slots, at('08:15'))).toBeUndefined();
  });

  it('is undefined on any day but the event day', () => {
    expect(currentSlot(slots, at('13:33') - 86_400_000)).toBeUndefined();
    expect(currentSlot(slots, at('13:33') + 86_400_000)).toBeUndefined();
  });

  it('reads start times saved without a time zone as Minneapolis time', () => {
    expect(currentSlot([`${day}T13:20`, `${day}T14:30`], at('13:33'))).toBe(`${day}T13:20`);
  });

  it('skips start times that are not dates', () => {
    expect(currentSlot(['TBD', slots[0]], at('09:30'))).toBe(slots[0]);
  });
});
