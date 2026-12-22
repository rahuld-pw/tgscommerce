import { describe, expect, it } from 'vitest';
import {
  canActAtLocation,
  hasRole,
  isAdmin,
  panelAccess,
  partnerSchoolIds,
  staffLocationIds,
} from '../src/roles';
import type { RoleGrant } from '../src/types';

const u = (...roles: RoleGrant[]) => ({ roles });

describe('role helpers', () => {
  const manager = u({ role: 'store_manager', locationId: 'L1' });
  const staff = u(
    { role: 'store_staff', locationId: 'L2' },
    { role: 'delivery_agent', locationId: 'L2' },
  );
  const admin = u({ role: 'central_admin', locationId: null });

  it('everyone is a customer', () => expect(hasRole(u(), 'customer')).toBe(true));
  it('detects admins', () => {
    expect(isAdmin(admin)).toBe(true);
    expect(isAdmin(manager)).toBe(false);
  });
  it('scopes staff to their own locations', () => {
    expect(staffLocationIds(manager)).toEqual(['L1']);
    expect(canActAtLocation(staff, 'L2')).toBe(true);
    expect(canActAtLocation(staff, 'L1')).toBe(false);
    expect(canActAtLocation(staff, 'L2', { managerOnly: true })).toBe(false);
    expect(canActAtLocation(manager, 'L1', { managerOnly: true })).toBe(true);
    expect(canActAtLocation(admin, 'anything')).toBe(true);
  });
  it('computes panel access', () => {
    expect(panelAccess(staff)).toEqual({ admin: false, store: true, agent: true, partner: false });
    expect(panelAccess(u())).toEqual({ admin: false, store: false, agent: false, partner: false });
  });
  it('gives school partners their schools only (D-132)', () => {
    const partner = u(
      { role: 'school_partner', locationId: null, schoolId: 'S1' },
      { role: 'school_partner', locationId: null, schoolId: 'S1' },
    );
    expect(panelAccess(partner).partner).toBe(true);
    expect(panelAccess(partner).admin).toBe(false);
    expect(partnerSchoolIds(partner)).toEqual(['S1']);
    expect(partnerSchoolIds(staff)).toEqual([]);
  });
});
