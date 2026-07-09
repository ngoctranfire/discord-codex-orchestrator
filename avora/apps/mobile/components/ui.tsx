import { palette, radius, spacing, typography } from "@avora/shared";
import type { PropsWithChildren, ReactNode } from "react";
import {
	ActivityIndicator,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	type TextInputProps,
	View,
	type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** Every visual value on these screens comes from @avora/shared theme tokens. */

export function Screen({
	children,
	scroll = true,
	padded = true,
}: PropsWithChildren<{ scroll?: boolean; padded?: boolean }>) {
	const insets = useSafeAreaInsets();
	const style = [
		styles.screenContent,
		padded && { paddingHorizontal: spacing.md },
		{ paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.xl },
	];
	if (!scroll) return <View style={[styles.screen, ...style]}>{children}</View>;
	return (
		<ScrollView
			style={styles.screen}
			contentContainerStyle={style}
			keyboardShouldPersistTaps="handled"
		>
			{children}
		</ScrollView>
	);
}

export function Title({ children }: { children: ReactNode }) {
	return <Text style={styles.title}>{children}</Text>;
}

export function Subtitle({ children }: { children: ReactNode }) {
	return <Text style={styles.subtitle}>{children}</Text>;
}

export function SectionHeading({ children }: { children: ReactNode }) {
	return <Text style={styles.sectionHeading}>{children}</Text>;
}

export function Button({
	label,
	onPress,
	variant = "primary",
	disabled = false,
	loading = false,
	style,
}: {
	label: string;
	onPress: () => void;
	variant?: "primary" | "secondary" | "danger" | "ghost";
	disabled?: boolean;
	loading?: boolean;
	style?: ViewStyle;
}) {
	const blocked = disabled || loading;
	return (
		<Pressable
			onPress={onPress}
			disabled={blocked}
			style={({ pressed }) => [
				styles.button,
				variant === "primary" && { backgroundColor: palette.accent },
				variant === "secondary" && {
					backgroundColor: palette.surfaceRaised,
					borderWidth: 1,
					borderColor: palette.border,
				},
				variant === "danger" && { backgroundColor: palette.danger },
				variant === "ghost" && { backgroundColor: "transparent" },
				(pressed || blocked) && { opacity: 0.6 },
				style,
			]}
		>
			{loading ? (
				<ActivityIndicator color={variant === "primary" ? palette.textOnAccent : palette.textPrimary} />
			) : (
				<Text
					style={[
						styles.buttonLabel,
						{
							color:
								variant === "primary" || variant === "danger"
									? palette.textOnAccent
									: variant === "ghost"
										? palette.accent
										: palette.textPrimary,
						},
					]}
				>
					{label}
				</Text>
			)}
		</Pressable>
	);
}

export function Input({
	label,
	...props
}: TextInputProps & { label?: string }) {
	return (
		<View style={{ gap: spacing.xs }}>
			{label ? <Text style={styles.inputLabel}>{label}</Text> : null}
			<TextInput
				placeholderTextColor={palette.textMuted}
				{...props}
				style={[styles.input, props.multiline && styles.inputMultiline, props.style]}
			/>
		</View>
	);
}

export function Chip({
	label,
	selected,
	onPress,
}: {
	label: string;
	selected: boolean;
	onPress: () => void;
}) {
	return (
		<Pressable
			onPress={onPress}
			style={[styles.chip, selected && { backgroundColor: palette.accentSoft, borderColor: palette.accent }]}
		>
			<Text style={[styles.chipLabel, selected && { color: palette.textPrimary }]}>{label}</Text>
		</Pressable>
	);
}

export function Badge({
	label,
	tone = "neutral",
}: {
	label: string;
	tone?: "neutral" | "accent" | "success" | "warning" | "danger";
}) {
	const toneColor = {
		neutral: palette.textSecondary,
		accent: palette.accent,
		success: palette.success,
		warning: palette.warning,
		danger: palette.danger,
	}[tone];
	return (
		<View style={[styles.badge, { borderColor: toneColor }]}>
			<Text style={[styles.badgeLabel, { color: toneColor }]}>{label}</Text>
		</View>
	);
}

export function Card({ children, style }: PropsWithChildren<{ style?: ViewStyle }>) {
	return <View style={[styles.card, style]}>{children}</View>;
}

export function EmptyState({ title, body }: { title: string; body: string }) {
	return (
		<View style={styles.empty}>
			<Text style={styles.emptyTitle}>{title}</Text>
			<Text style={styles.emptyBody}>{body}</Text>
		</View>
	);
}

export function Loading() {
	return (
		<View style={[styles.screen, styles.center]}>
			<ActivityIndicator color={palette.accent} size="large" />
		</View>
	);
}

export function ErrorText({ children }: { children: ReactNode }) {
	if (!children) return null;
	return <Text style={styles.errorText}>{children}</Text>;
}

const styles = StyleSheet.create({
	screen: { flex: 1, backgroundColor: palette.bg },
	screenContent: { gap: spacing.md },
	center: { alignItems: "center", justifyContent: "center" },
	title: { ...typography.display, color: palette.textPrimary },
	subtitle: { ...typography.body, color: palette.textSecondary },
	sectionHeading: {
		...typography.label,
		color: palette.textMuted,
		textTransform: "uppercase",
		marginTop: spacing.sm,
	},
	button: {
		borderRadius: radius.pill,
		paddingVertical: 14,
		paddingHorizontal: spacing.lg,
		alignItems: "center",
		justifyContent: "center",
	},
	buttonLabel: { ...typography.heading },
	inputLabel: { ...typography.label, color: palette.textSecondary },
	input: {
		backgroundColor: palette.surface,
		borderWidth: 1,
		borderColor: palette.border,
		borderRadius: radius.md,
		paddingHorizontal: spacing.md,
		paddingVertical: 12,
		color: palette.textPrimary,
		...typography.body,
	},
	inputMultiline: { minHeight: 110, textAlignVertical: "top" },
	chip: {
		borderRadius: radius.pill,
		borderWidth: 1,
		borderColor: palette.border,
		paddingHorizontal: spacing.md,
		paddingVertical: 8,
		backgroundColor: palette.surface,
	},
	chipLabel: { ...typography.caption, color: palette.textSecondary },
	badge: {
		borderRadius: radius.pill,
		borderWidth: 1,
		paddingHorizontal: spacing.sm,
		paddingVertical: 2,
		alignSelf: "flex-start",
	},
	badgeLabel: { ...typography.label },
	card: {
		backgroundColor: palette.surface,
		borderRadius: radius.lg,
		borderWidth: 1,
		borderColor: palette.border,
		padding: spacing.md,
		gap: spacing.sm,
	},
	empty: {
		alignItems: "center",
		gap: spacing.sm,
		paddingVertical: spacing.xxl,
		paddingHorizontal: spacing.lg,
	},
	emptyTitle: { ...typography.heading, color: palette.textPrimary },
	emptyBody: { ...typography.body, color: palette.textMuted, textAlign: "center" },
	errorText: { ...typography.caption, color: palette.danger },
});
