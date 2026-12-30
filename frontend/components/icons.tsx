import paths from "./framework7.json";

// Framework7 Icons 5.0.5. Only the paths used by Daybook are shipped.
type IconProps = {
  size?: number;
  className?: string;
  "aria-label"?: string;
};

function symbol(name: keyof typeof paths) {
  return function Icon({ size = 20, className, "aria-label": label }: IconProps) {
    return <svg width={size} height={size} viewBox="0 0 56 56" fill="currentColor"
      className={className} focusable="false" aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined} aria-label={label}>
      <path d={paths[name]}/>
    </svg>;
  };
}

export const ArrowDownRight = symbol("arrow-down-right");
export const ArrowDownToLine = symbol("arrow-down-to-line");
export const ArrowLeft = symbol("arrow-left");
export const ArrowLeftRight = symbol("arrow-right-arrow-left");
export const ArrowRight = symbol("arrow-right");
export const ArrowUpRight = symbol("arrow-up-right");
export const CalendarClock = symbol("clock");
export const CalendarDays = symbol("calendar");
export const ChartPie = symbol("chart-pie");
export const Check = symbol("checkmark");
export const ChevronDown = symbol("chevron-down");
export const ChevronLeft = symbol("chevron-left");
export const ChevronRight = symbol("chevron-right");
export const Circle = symbol("circle");
export const CircleAlert = symbol("exclamationmark-circle");
export const CircleCheck = symbol("checkmark-circle");
export const ClipboardList = symbol("doc-on-clipboard");
export const Code = symbol("chevron-left-slash-chevron-right");
export const CreditCard = symbol("creditcard");
export const Delete = symbol("delete-left");
export const Divide = symbol("divide");
export const Ellipsis = symbol("ellipsis");
export const FileChart = symbol("doc-chart");
export const FileUp = symbol("arrow-up-doc");
export const Flag = symbol("flag");
export const Folder = symbol("folder");
export const Loan = symbol("arrow-up-arrow-down-square");
export const History = symbol("gobackward");
export const House = symbol("house");
export const Landmark = symbol("building-columns");
export const Layers = symbol("layers");
export const ListFilter = symbol("line-horizontal-3-decrease-circle");
export const ListTodo = symbol("text-badge-checkmark");
export const Loading = symbol("arrow-clockwise");
export const Lock = symbol("lock");
export const LogOut = symbol("square-arrow-right");
export const Minus = symbol("minus");
export const Pencil = symbol("pencil");
export const SavingsGoal = symbol("scope");
export const Plus = symbol("plus");
export const Receipt = symbol("doc-text");
export const Search = symbol("search");
export const Settings = symbol("gear-alt");
export const Shield = symbol("lock-shield");
export const Sliders = symbol("slider-horizontal-3");
export const Trash = symbol("trash");
export const Person = symbol("person");
export const Wallet = symbol("wallet");
export const X = symbol("xmark");
