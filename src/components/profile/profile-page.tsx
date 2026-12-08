import { redirect } from "next/navigation";
import RoleDashboardShell from "@/components/dashboard/role-dashboard-shell";
import ProfileForm from "@/components/profile/profile-form";
import { connectDB } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth-guards";
import { Subject } from "@/models";
import { User } from "@/models/User";

interface ProfilePageProps {
  role: "student" | "instructor" | "admin";
}

const roleTitles = {
  student: "học viên",
  instructor: "giảng viên",
  admin: "Admin",
};

export default async function ProfilePage({ role }: ProfilePageProps) {
  const user = await getCurrentUser();

  if (!user) {
    redirect(`/auth/login?callbackUrl=/${role}/profile`);
  }

  if (user.role !== role) {
    redirect("/unauthorized");
  }

  await connectDB();
  const [profile, rawSubjects] = await Promise.all([
    User.findById(user.id)
      .select(
        "name email phone_number date_of_birth school_name specialty_subject_id role createdAt",
      )
      .lean(),
    role === "instructor"
      ? Subject.find({})
          .select("subject_name description is_locked")
          .sort({ subject_name: 1 })
          .lean()
      : Promise.resolve([]),
  ]);

  if (!profile) {
    redirect("/unauthorized");
  }

  const subjects = rawSubjects.map((s) => ({
    _id: String(s._id),
    subject_name: s.subject_name,
    description: s.description || "",
    is_locked: Boolean(s.is_locked),
  }));

  return (
    <RoleDashboardShell
      user={user}
      title="Thông Tin Cá Nhân"
      subtitle={`Quản lý thông tin tài khoản ${roleTitles[role]} của bạn`}
    >
      <ProfileForm
        name={profile.name}
        email={profile.email}
        phoneNumber={profile.phone_number ?? ""}
        schoolName={profile.school_name ?? ""}
        dateOfBirth={
          profile.date_of_birth
            ? new Date(profile.date_of_birth).toISOString().slice(0, 10)
            : ""
        }
        specialtySubjectId={
          profile.specialty_subject_id
            ? String(profile.specialty_subject_id)
            : ""
        }
        subjects={subjects}
        role={role}
        startDate={new Intl.DateTimeFormat("vi-VN", {
          dateStyle: "long",
          timeZone: "Asia/Ho_Chi_Minh",
        }).format(profile.createdAt)}
      />
    </RoleDashboardShell>
  );
}
