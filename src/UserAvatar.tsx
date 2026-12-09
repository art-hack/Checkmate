import { useState, type FC } from 'react';
import { HardDrive, User as UserIcon } from 'lucide-react';
import type { User } from './types';

interface UserAvatarProps {
  user: User;
  size?: 'sm' | 'lg';
}

const UserAvatar: FC<UserAvatarProps> = ({ user, size = 'sm' }) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(user.photoURL && failedUrl !== user.photoURL);

  const dims = size === 'lg' ? 'w-11 h-11 text-base' : 'w-7 h-7 text-xs';
  const iconDims = size === 'lg' ? 'w-5 h-5' : 'w-3.5 h-3.5';

  if (showImage && user.photoURL) {
    return (
      <img
        src={user.photoURL}
        alt={user.displayName || 'User avatar'}
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(user.photoURL)}
        className={`${dims} rounded-full object-cover border border-slate-200 dark:border-slate-700 flex-shrink-0 shadow-xs`}
      />
    );
  }

  if (user.isLocal) {
    return (
      <div
        className={`${dims} rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 flex items-center justify-center flex-shrink-0`}
      >
        <HardDrive className={iconDims} />
      </div>
    );
  }

  const initials = (user.displayName || user.email || '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() || '')
    .join('');

  return (
    <div
      className={`${dims} rounded-full bg-action-indigo text-white font-bold flex items-center justify-center flex-shrink-0 shadow-xs`}
    >
      {initials || <UserIcon className={iconDims} />}
    </div>
  );
};

export default UserAvatar;
