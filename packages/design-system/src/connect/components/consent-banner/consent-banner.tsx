import { PowerhouseButton } from "#design-system";
import { twMerge } from "tailwind-merge";
import { useState } from "react";

export type CookieInput = {
  id: string;
  label: string;
  value: boolean;
};

export interface CookieBannerProps extends Omit<
  React.HTMLAttributes<HTMLDivElement>,
  "onSubmit"
> {
  cookies: CookieInput[];
  submitLabel?: string;
  rejectLabel?: string;
  onSubmit?: (cookies: CookieInput[]) => void;
  onReject?: () => void;
}

export const CookieBanner: React.FC<CookieBannerProps> = (props) => {
  const {
    children,
    cookies,
    submitLabel,
    rejectLabel,
    onSubmit = () => {},
    onReject = () => {},
    className,
    ...divProps
  } = props;

  const [cookiesValue, setCookiesValue] = useState(cookies);

  const handleOnChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { id, checked } = event.target;

    setCookiesValue((prevState) =>
      prevState.map((cookie) =>
        cookie.id === id ? { ...cookie, value: checked } : cookie,
      ),
    );
  };

  const buttonStyles = "h-8 w-full text-base sm:w-auto sm:min-w-64";

  return (
    <div
      className={twMerge(
        "flex flex-col items-center",
        typeof className === "string" && className,
      )}
      {...divProps}
    >
      <div className="text-center">{children}</div>
      <div className="my-8 flex flex-wrap justify-center gap-x-16 gap-y-2 text-sm font-medium">
        {cookiesValue.map((cookie, i) => (
          <div className="cursor-pointer" key={i}>
            <input
              checked={cookie.value}
              className="mr-1 size-3 cursor-pointer rounded-sm border-2 border-foreground accent-primary focus:outline-none"
              id={cookie.id}
              onChange={handleOnChange}
              type="checkbox"
            />
            <label
              className="cursor-pointer text-foreground select-none"
              htmlFor={cookie.id}
            >
              {cookie.label}
            </label>
          </div>
        ))}
      </div>
      <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:gap-x-8">
        <PowerhouseButton
          className={buttonStyles}
          color="light"
          onClick={() => onReject()}
          size="small"
          key={"button-reject"}
        >
          {rejectLabel}
        </PowerhouseButton>
        <PowerhouseButton
          className={buttonStyles}
          onClick={() => onSubmit(cookiesValue)}
          size="small"
          key={"button-submit"}
        >
          {submitLabel}
        </PowerhouseButton>
      </div>
    </div>
  );
};
