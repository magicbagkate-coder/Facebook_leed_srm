import { isLikeSticker, isThanksOrRefusal } from '#app/monitor/bot-texts.js';
import { DIALOG_WINDOW_MS } from '#app/monitor/monitor.constants.js';
import type { SitniksMessage } from '#app/sitniks/sitniks.types.js';

type ClosingReplyOptions = {
  // Newest first
  messages: SitniksMessage[];
  index: number;
  userId: string;
};

const EMOJI_PATTERN = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u200D|\uFE0F/gu;
const PUNCTUATION_PATTERN = /[\s.,!:;()-]+/gu;
const TEXT_SMILE_PATTERN = /^[\s:;)-]*\)[\s:;)-]*$/;
const ACKNOWLEDGEMENTS = new Set([
  'ок',
  'ok',
  'окей',
  'добре',
  'гаразд',
  'хорошо',
  'зрозуміло',
  'зрозуміла',
  'понятно',
  'поняла',
]);

// "Якщо у вас будуть ще питання - з радістю Вас проконсультуємо"
const FAREWELL_PATTERN =
  /(будуть|виникнуть|будут|возникнут).{0,15}(питання|запитання|вопросы)|з радістю.{0,15}(проконсульту|допоможемо)|(гарного|чудового|хорошего) (дня|вечора|вечера)/u;
const LINK_PATTERN = /https?:\/\/\S+/gu;

/** "Ок", "Добре", "Зрозуміло" or only smiles: what it means depends on the messages before it. */
export function isAcknowledgement(text: string | undefined): boolean {
  const value = (text ?? '').toLowerCase();
  if (TEXT_SMILE_PATTERN.test(value)) return true;
  const withoutEmoji = value.replace(EMOJI_PATTERN, ' ');
  const words = withoutEmoji.split(PUNCTUATION_PATTERN).filter((word) => word !== '');
  if (words.length === 0) return withoutEmoji !== value;
  return words.every((word) => ACKNOWLEDGEMENTS.has(word));
}

function isQuestion(message: SitniksMessage): boolean {
  return (message.text ?? '').replace(LINK_PATTERN, '').includes('?');
}

function isManagerFarewell(message: SitniksMessage): boolean {
  return message.managerName !== undefined && FAREWELL_PATTERN.test((message.text ?? '').toLowerCase());
}

/** The client had thanked or refused, and nothing but acknowledgements and likes came from the client after that. */
function isAlreadyClosed(older: SitniksMessage[], userId: string): boolean {
  const meaningful = older.find(
    (message) => message.sentBy === userId && !isLikeSticker(message) && !isAcknowledgement(message.text),
  );
  return meaningful !== undefined && isThanksOrRefusal(meaningful.text);
}

/**
 * An acknowledgement that only ends the talk: it follows thanks, a refusal or a farewell of the manager.
 * Right after our question ("Надіслати більше фото?") the same word is an agreement, so it stays a live reply.
 */
export function isClosingReply(options: ClosingReplyOptions): boolean {
  const { messages, index, userId } = options;
  const message = messages[index];
  if (!isAcknowledgement(message.text)) return false;
  const oldestMs = Date.parse(message.createdAt) - DIALOG_WINDOW_MS;
  const older = messages.slice(index + 1).filter((item) => Date.parse(item.createdAt) >= oldestMs);
  const previousClientIndex = older.findIndex((item) => item.sentBy === userId);
  const answered = previousClientIndex === -1 ? older : older.slice(0, previousClientIndex);
  if (answered.some(isQuestion)) return false;
  return answered.some(isManagerFarewell) || isAlreadyClosed(older, userId);
}
