import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const { updateProfileImage, toast } = vi.hoisted(() => ({
  updateProfileImage: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('../../lib/api', () => ({ authApi: { updateProfileImage: (...a) => updateProfileImage(...a) } }));
vi.mock('react-hot-toast', () => ({ default: toast }));

import ProfilePhoto from './ProfilePhoto';
import { validateProfileImage, syncStoredUser, MAX_PROFILE_IMAGE_BYTES } from '../../lib/profilePhoto';

const file = (name, type, size = 1000) => {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};
const choose = (f) => fireEvent.change(screen.getByTestId('profile-photo-input'), { target: { files: [f] } });

beforeEach(() => {
  updateProfileImage.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  localStorage.clear();
  global.URL.createObjectURL = vi.fn(() => 'blob:preview');
  global.URL.revokeObjectURL = vi.fn();
});

describe('validateProfileImage', () => {
  it('accepts JPG and PNG up to 5 MB', () => {
    expect(validateProfileImage(file('a.jpg', 'image/jpeg'))).toBeNull();
    expect(validateProfileImage(file('a.png', 'image/png', MAX_PROFILE_IMAGE_BYTES))).toBeNull();
  });
  it('rejects other types, oversize and empty files', () => {
    expect(validateProfileImage(file('a.gif', 'image/gif'))).toMatch(/JPG or PNG/);
    expect(validateProfileImage(file('a.pdf', 'application/pdf'))).toMatch(/JPG or PNG/);
    expect(validateProfileImage(file('a.webp', 'image/webp'))).toMatch(/JPG or PNG/);
    expect(validateProfileImage(file('big.png', 'image/png', MAX_PROFILE_IMAGE_BYTES + 1))).toMatch(/5 MB/);
    expect(validateProfileImage(file('e.png', 'image/png', 0))).toMatch(/empty/);
    expect(validateProfileImage(null)).toBeTruthy();
  });
});

describe('syncStoredUser', () => {
  it('refreshes every cached copy that exists, and never creates a session', () => {
    localStorage.setItem('user', JSON.stringify({ _id: 'u1', image: '' }));
    localStorage.setItem('vendorData', JSON.stringify({ user: { _id: 'u1', image: '' }, token: 't' }));
    syncStoredUser({ _id: 'u1', image: 'https://cdn/x.png' });
    expect(JSON.parse(localStorage.getItem('user')).image).toBe('https://cdn/x.png');
    expect(JSON.parse(localStorage.getItem('vendorData')).user.image).toBe('https://cdn/x.png');
    expect(JSON.parse(localStorage.getItem('vendorData')).token).toBe('t');
    expect(localStorage.getItem('supplierData')).toBeNull();
    expect(localStorage.getItem('userData')).toBeNull();
  });
  it('survives corrupt cache entries', () => {
    localStorage.setItem('user', '{not json');
    expect(() => syncStoredUser({ image: 'x' })).not.toThrow();
  });
});

describe('<ProfilePhoto />', () => {
  it('shows a neutral placeholder (not a stock photo) when there is no photo', () => {
    render(<ProfilePhoto user={{ _id: 'u1', image: '' }} />);
    expect(screen.getByTestId('photo-placeholder')).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Profile' })).toBeNull();
  });

  it('shows the real photo when there is one', () => {
    render(<ProfilePhoto user={{ _id: 'u1', image: 'https://cdn/me.png' }} />);
    expect(screen.getByRole('img', { name: 'Profile' }).getAttribute('src')).toBe('https://cdn/me.png');
    expect(screen.queryByTestId('photo-placeholder')).toBeNull();
  });

  it('falls back to the placeholder if the saved photo URL is broken', () => {
    render(<ProfilePhoto user={{ _id: 'u1', image: 'https://cdn/gone.png' }} />);
    fireEvent.error(screen.getByRole('img', { name: 'Profile' }));
    expect(screen.getByTestId('photo-placeholder')).toBeTruthy();
  });

  it('has a visible edit (pencil) button on the photo, and none when not editable', () => {
    const { unmount } = render(<ProfilePhoto user={{ _id: 'u1' }} />);
    expect(screen.getByRole('button', { name: 'Edit profile photo' })).toBeTruthy();
    unmount();
    render(<ProfilePhoto user={{ _id: 'u1' }} editable={false} />);
    expect(screen.queryByRole('button', { name: 'Edit profile photo' })).toBeNull();
  });

  it('the file picker only offers JPG / PNG', () => {
    render(<ProfilePhoto user={{ _id: 'u1' }} />);
    expect(screen.getByTestId('profile-photo-input').getAttribute('accept')).toBe('image/png,image/jpeg');
  });

  it('choosing a valid photo previews it with Save / Cancel and does NOT upload yet', () => {
    render(<ProfilePhoto user={{ _id: 'u1', image: '' }} />);
    choose(file('me.png', 'image/png'));
    expect(screen.getByRole('img', { name: 'Profile' }).getAttribute('src')).toBe('blob:preview');
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(updateProfileImage).not.toHaveBeenCalled();
  });

  it('Cancel discards the preview and keeps the old photo', () => {
    render(<ProfilePhoto user={{ _id: 'u1', image: 'https://cdn/old.png' }} />);
    choose(file('me.png', 'image/png'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('img', { name: 'Profile' }).getAttribute('src')).toBe('https://cdn/old.png');
    expect(screen.queryByTestId('profile-photo-actions')).toBeNull();
    expect(updateProfileImage).not.toHaveBeenCalled();
  });

  it('Save uploads the file, refreshes the cached account and reports the new account', async () => {
    localStorage.setItem('user', JSON.stringify({ _id: 'u1', image: '' }));
    const updated = { _id: 'u1', image: 'https://cdn/new.png' };
    updateProfileImage.mockResolvedValue(updated);
    const onUpdated = vi.fn();
    render(<ProfilePhoto user={{ _id: 'u1', image: '' }} onUpdated={onUpdated} />);

    const f = file('me.png', 'image/png');
    choose(f);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onUpdated).toHaveBeenCalledWith(updated));
    expect(updateProfileImage).toHaveBeenCalledTimes(1);
    const [id, form] = updateProfileImage.mock.calls[0];
    expect(id).toBe('u1');
    expect(form.get('image')).toBe(f);
    expect(JSON.parse(localStorage.getItem('user')).image).toBe('https://cdn/new.png');
    expect(toast.success).toHaveBeenCalled();
    expect(screen.queryByTestId('profile-photo-actions')).toBeNull();
  });

  it('a failed upload shows the server message, keeps the preview so the person can retry', async () => {
    updateProfileImage.mockRejectedValue(new Error('Could not upload the image right now. Please try again.'));
    const onUpdated = vi.fn();
    render(<ProfilePhoto user={{ _id: 'u1', image: '' }} onUpdated={onUpdated} />);
    choose(file('me.png', 'image/png'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not upload the image right now. Please try again.'));
    expect(onUpdated).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy(); // can retry
  });

  it('rejects a wrong file type or a huge file immediately, without a preview or any request', () => {
    render(<ProfilePhoto user={{ _id: 'u1', image: '' }} />);
    choose(file('notes.txt', 'text/plain'));
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/JPG or PNG/));
    choose(file('big.png', 'image/png', MAX_PROFILE_IMAGE_BYTES + 1));
    expect(toast.error).toHaveBeenLastCalledWith(expect.stringMatching(/5 MB/));
    expect(screen.queryByTestId('profile-photo-actions')).toBeNull();
    expect(updateProfileImage).not.toHaveBeenCalled();
  });
});
