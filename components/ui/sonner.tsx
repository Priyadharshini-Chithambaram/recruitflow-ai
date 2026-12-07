"use client";

import { Toaster as Sonner } from "sonner";
import { useTheme } from "@/components/theme-toggle";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme } = useTheme();
  return (
    <Sonner
      theme={theme}
      position="top-center"
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:rounded-xl group-[.toaster]:border group-[.toaster]:border-border group-[.toaster]:bg-card group-[.toaster]:text-foreground group-[.toaster]:shadow-lg group-[.toaster]:px-4 group-[.toaster]:py-3 group-[.toaster]:text-sm",
          title: "group-[.toast]:font-medium group-[.toast]:text-foreground",
          description: "group-[.toast]:text-xs group-[.toast]:text-muted-foreground",
          actionButton:
            "group-[.toast]:rounded-md group-[.toast]:bg-primary group-[.toast]:text-primary-foreground group-[.toast]:text-xs group-[.toast]:font-medium",
          cancelButton:
            "group-[.toast]:rounded-md group-[.toast]:bg-muted group-[.toast]:text-muted-foreground group-[.toast]:text-xs",
          success: "group-[.toaster]:border-success/35 group-[.toaster]:[&_svg]:text-success",
          error: "group-[.toaster]:border-destructive/40 group-[.toaster]:[&_svg]:text-destructive",
          warning: "group-[.toaster]:border-warning/40 group-[.toaster]:[&_svg]:text-warning",
          info: "group-[.toaster]:border-info/35 group-[.toaster]:[&_svg]:text-info",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
