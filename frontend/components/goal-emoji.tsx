import { Minus } from "lucide-react";

const choices = [
  ["✈️", "Travel"],
  ["🏠", "Home"],
  ["🚗", "Car"],
  ["💻", "Technology"],
  ["🎓", "Education"],
  ["🛟", "Emergency fund"],
  ["🐷", "Savings"],
  ["🎁", "Gift"],
  ["🛋️", "Furniture"],
  ["📱", "Phone"],
  ["🎮", "Gaming"],
  ["🛍️", "Shopping"],
  ["🎯", "Personal goal"],
  ["", "No emoji"],
] as const;

export function GoalEmojiPicker({ value = "" }: { value?: string }) {
  return (
    <fieldset className="goal-emoji-picker wide-field">
      <legend>Goal emoji</legend>
      <div className="goal-emoji-options">
        {choices.map(([emoji, label]) => (
          <label key={label} title={label}>
            <input type="radio" name="emoji" value={emoji} defaultChecked={emoji === value} aria-label={label} />
            <span aria-hidden="true">{emoji || <Minus size={18} />}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function GoalEmoji({ emoji }: { emoji: string }) {
  return <span className="goal-emoji" aria-hidden="true">{emoji}</span>;
}
