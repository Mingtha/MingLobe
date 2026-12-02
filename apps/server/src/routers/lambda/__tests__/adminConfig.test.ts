// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { adminConfigRouter } from '../adminConfig';

const { mockIsAdmin, mockService, mockSignupAllowlist } = vi.hoisted(() => ({
  mockIsAdmin: vi.fn(),
  mockService: {
    deleteMember: vi.fn(),
    listMembers: vi.fn(async () => []),
    setMemberDisabled: vi.fn(),
  },
  mockSignupAllowlist: {
    getSignupAllowlist: vi.fn(async () => []),
    setSignupAllowlist: vi.fn(),
  },
}));

vi.mock('@/database/utils/providerConfigOwner', () => ({ isProviderConfigAdmin: mockIsAdmin }));
vi.mock('@/database/utils/signupAllowlist', () => mockSignupAllowlist);
vi.mock('@/server/services/memberAdmin', () => mockService);

const caller = adminConfigRouter.createCaller({ userId: 'caller' } as any);

describe('adminConfig member management', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ['legacy full-access API key (null)', null],
    ['wildcard full-access API key ([*])', ['*']],
    ['restricted API key', ['ai_provider:read']],
  ])('rejects all adminConfig procedures for %s', async (_label, apiKeyScopes) => {
    const apiCaller = adminConfigRouter.createCaller({
      apiKeyScopes,
      userId: 'caller',
    } as any);

    await expect(apiCaller.getAdminStatus()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(apiCaller.listMembers()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(apiCaller.getSignupAllowlist()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(apiCaller.updateSignupAllowlist({ entries: ['a@b.com'] })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      apiCaller.setMemberDisabled({ disabled: true, userId: 'u' }),
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(apiCaller.deleteMember({ userId: 'u' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });

    expect(mockIsAdmin).not.toHaveBeenCalled();
    expect(mockService.listMembers).not.toHaveBeenCalled();
    expect(mockService.setMemberDisabled).not.toHaveBeenCalled();
    expect(mockService.deleteMember).not.toHaveBeenCalled();
    expect(mockSignupAllowlist.getSignupAllowlist).not.toHaveBeenCalled();
    expect(mockSignupAllowlist.setSignupAllowlist).not.toHaveBeenCalled();
  });

  it('rejects every member operation from a non-admin', async () => {
    mockIsAdmin.mockResolvedValue(false);

    await expect(caller.listMembers()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(caller.setMemberDisabled({ disabled: true, userId: 'u' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(caller.deleteMember({ userId: 'u' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(mockService.setMemberDisabled).not.toHaveBeenCalled();
    expect(mockService.deleteMember).not.toHaveBeenCalled();
  });

  it('passes the admin as the acting account', async () => {
    mockIsAdmin.mockResolvedValue(true);

    await caller.deleteMember({ userId: 'u' });

    expect(mockService.deleteMember).toHaveBeenCalledWith(expect.anything(), 'caller', 'u');
  });
});
