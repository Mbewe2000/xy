import { Minus } from "./icons";
import { MoneyIcon } from "./money-icon";
import Image from "next/image";

const choices = [
  ["✈️", "Travel", "travel"],
  ["🏠", "Home", "home"],
  ["🚗", "Car", "car"],
  ["💻", "Technology", "technology"],
  ["🎓", "Education", "education"],
  ["🛟", "Emergency fund", "emergency"],
  ["🐷", "Savings", "savings"],
  ["🎁", "Gift", "gift"],
  ["🛋️", "Furniture", "furniture"],
  ["📱", "Phone", "phone"],
  ["🎮", "Gaming", "gaming"],
  ["🛍️", "Shopping", "shopping"],
  ["🎯", "Personal goal", "target"],
  ["", "No icon", ""],
] as const;

export function GoalEmojiPicker({ value = "" }: { value?: string }) {
  return (
    <fieldset className="goal-emoji-picker wide-field">
      <legend>Goal icon</legend>
      <div className="goal-emoji-options">
        {choices.map(([emoji, label]) => (
          <label key={label} title={label}>
            <input type="radio" name="emoji" value={emoji} defaultChecked={emoji === value} aria-label={label} />
            <span aria-hidden="true">{emoji ? <GoalEmoji emoji={emoji} /> : <Minus size={18} />}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function GoalEmoji({ emoji }: { emoji: string }) {
  if (!emoji) return <MoneyIcon name="savings"/>;
  const file = choices.find(([value]) => value === emoji)?.[2];
  return file ? (
    <Image className="goal-emoji" src={`/goal-icons/${file}.webp`} width={32} height={32} alt="" unoptimized />
  ) : (
    <span className="goal-emoji" aria-hidden="true">{emoji}</span>
  );
}
