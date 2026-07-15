import { TiePolicy } from '@/common/enums';

export interface GameSettings {
  civilianCount: number;
  undercoverCount: number;
  hasMrWhite: boolean;
  discussionSeconds: number;
  votingSeconds: number;
  maxRounds: number;
  randomizeFirstSpeaker: boolean;
  revealEliminatedRole: boolean;
  allowMrWhiteGuess: boolean;
  tiePolicy: TiePolicy;
  wordPackId?: string;
  language: string;
}

export const defaultGameSettings: GameSettings = {
  civilianCount: 3,
  undercoverCount: 1,
  hasMrWhite: false,
  discussionSeconds: 60,
  votingSeconds: 45,
  maxRounds: 8,
  randomizeFirstSpeaker: true,
  revealEliminatedRole: true,
  allowMrWhiteGuess: true,
  tiePolicy: TiePolicy.REVOTE,
  language: 'vi',
};

export function validateGameSettings(settings: GameSettings, playerCount: number): string[] {
  const errors: string[] = [];
  const mrWhiteCount = settings.hasMrWhite ? 1 : 0;
  const configuredTotal = settings.civilianCount + settings.undercoverCount + mrWhiteCount;
  if (playerCount < 3) errors.push('Cần ít nhất 3 người chơi.');
  if (settings.civilianCount < 1) errors.push('Luôn phải có ít nhất một Civilian.');
  if (settings.undercoverCount < 1) errors.push('Cần ít nhất một Undercover.');
  if (settings.undercoverCount >= settings.civilianCount) {
    errors.push('Số Undercover phải nhỏ hơn số Civilian khi bắt đầu.');
  }
  if (configuredTotal !== playerCount) {
    errors.push('Tổng số vai phải bằng số người chơi trong phòng.');
  }
  if (settings.discussionSeconds < 10 || settings.votingSeconds < 10) {
    errors.push('Thời gian mỗi lượt phải từ 10 giây trở lên.');
  }
  if (settings.maxRounds < 1) errors.push('Số vòng tối đa phải lớn hơn 0.');
  return errors;
}
