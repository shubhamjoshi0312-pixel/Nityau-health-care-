import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/app_strings.dart';
import '../../../core/theme/app_colors.dart';
import '../../auth/domain/auth_state.dart';
import '../../auth/domain/user_role.dart';
import '../../auth/presentation/auth_notifier.dart';
import '../../availability/presentation/staff_availability_screen.dart';
import '../../assignments/presentation/staff_assignments_screen.dart';

class StaffNavigationItem {
  final String label;
  final IconData icon;
  final IconData selectedIcon;

  const StaffNavigationItem({
    required this.label,
    required this.icon,
    required this.selectedIcon,
  });
}

class StaffAppShell extends ConsumerStatefulWidget {
  const StaffAppShell({super.key});

  @override
  ConsumerState<StaffAppShell> createState() => _StaffAppShellState();
}

class _StaffAppShellState extends ConsumerState<StaffAppShell> {
  int _currentIndex = 0;

  List<StaffNavigationItem> _getNavigationItemsForRole(UserRole role) {
    switch (role) {
      case UserRole.gda:
        return [
          const StaffNavigationItem(
            label: 'Dashboard',
            icon: Icons.dashboard_outlined,
            selectedIcon: Icons.dashboard,
          ),
          const StaffNavigationItem(
            label: 'Care',
            icon: Icons.healing_outlined,
            selectedIcon: Icons.healing,
          ),
          const StaffNavigationItem(
            label: 'Tasks',
            icon: Icons.checklist_outlined,
            selectedIcon: Icons.checklist,
          ),
          const StaffNavigationItem(
            label: 'Notifications',
            icon: Icons.notifications_outlined,
            selectedIcon: Icons.notifications,
          ),
          const StaffNavigationItem(
            label: 'Profile',
            icon: Icons.person_outline,
            selectedIcon: Icons.person,
          ),
        ];

      case UserRole.criticalCareNurse:
      case UserRole.icuNurse:
        return [
          const StaffNavigationItem(
            label: 'Dashboard',
            icon: Icons.dashboard_outlined,
            selectedIcon: Icons.dashboard,
          ),
          const StaffNavigationItem(
            label: 'Patients',
            icon: Icons.bed_outlined,
            selectedIcon: Icons.bed,
          ),
          const StaffNavigationItem(
            label: 'Clinical Tasks',
            icon: Icons.assignment_outlined,
            selectedIcon: Icons.assignment,
          ),
          const StaffNavigationItem(
            label: 'Vitals',
            icon: Icons.monitor_heart_outlined,
            selectedIcon: Icons.monitor_heart,
          ),
          const StaffNavigationItem(
            label: 'Notifications',
            icon: Icons.notifications_outlined,
            selectedIcon: Icons.notifications,
          ),
          const StaffNavigationItem(
            label: 'Profile',
            icon: Icons.person_outline,
            selectedIcon: Icons.person,
          ),
        ];

      case UserRole.staffNurse:
        return [
          const StaffNavigationItem(
            label: 'Dashboard',
            icon: Icons.dashboard_outlined,
            selectedIcon: Icons.dashboard,
          ),
          const StaffNavigationItem(
            label: 'Patients/Care',
            icon: Icons.medical_services_outlined,
            selectedIcon: Icons.medical_services,
          ),
          const StaffNavigationItem(
            label: 'Tasks',
            icon: Icons.task_alt_outlined,
            selectedIcon: Icons.task_alt,
          ),
          const StaffNavigationItem(
            label: 'Notifications',
            icon: Icons.notifications_outlined,
            selectedIcon: Icons.notifications,
          ),
          const StaffNavigationItem(
            label: 'Profile',
            icon: Icons.person_outline,
            selectedIcon: Icons.person,
          ),
        ];

      case UserRole.unauthorized:
      default:
        return [
          const StaffNavigationItem(
            label: 'Unauthorized',
            icon: Icons.lock_outline,
            selectedIcon: Icons.lock,
          ),
          const StaffNavigationItem(
            label: 'Profile',
            icon: Icons.person_outline,
            selectedIcon: Icons.person,
          ),
        ];
    }
  }

  Color _getRoleBadgeColor(UserRole role) {
    switch (role) {
      case UserRole.criticalCareNurse:
        return AppColors.icuBadge;
      case UserRole.gda:
        return AppColors.gdaBadge;
      case UserRole.staffNurse:
      default:
        return AppColors.nurseBadge;
    }
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authNotifierProvider);
    final userSession = authState is Authenticated ? authState.session : null;
    final role = userSession?.role ?? UserRole.staffNurse;
    final navItems = _getNavigationItemsForRole(role);

    if (_currentIndex >= navItems.length) {
      _currentIndex = 0;
    }

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        title: Row(
          children: [
            const Icon(Icons.local_hospital, color: AppColors.primary, size: 24),
            const SizedBox(width: 8),
            Text(
              AppStrings.appName,
              style: const TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.bold,
                color: AppColors.onBackground,
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.logout, color: AppColors.onSurfaceVariant),
            tooltip: AppStrings.logout,
            onPressed: () {
              ref.read(authNotifierProvider.notifier).logout();
            },
          ),
        ],
      ),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(20.0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Clinical Duty Console Header
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(color: AppColors.outlineVariant),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text(
                          'Duty Console (Active)',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.bold,
                            color: AppColors.onBackground,
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                          decoration: BoxDecoration(
                            color: _getRoleBadgeColor(role).withOpacity(0.12),
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Text(
                            role.label.toUpperCase(),
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.bold,
                              color: _getRoleBadgeColor(role),
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      userSession != null && userSession.mobile.isNotEmpty
                          ? 'Staff ID: ${userSession.userId} • Mobile: +91 ${userSession.mobile}'
                          : 'Staff ID: ${userSession?.userId ?? "Duty Authorized"}',
                      style: const TextStyle(
                        fontSize: 13,
                        color: AppColors.onSurfaceVariant,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 24),

              // Module Content Area
              Expanded(
                child: _currentIndex == 1
                    ? const StaffAvailabilityScreen()
                    : _currentIndex == 2
                        ? const StaffAssignmentsScreen()
                        : Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(24),
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(color: AppColors.outlineVariant),
                        ),
                        child: Center(
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Icon(
                                navItems[_currentIndex].selectedIcon,
                                size: 56,
                                color: _getRoleBadgeColor(role).withOpacity(0.6),
                              ),
                              const SizedBox(height: 16),
                              Text(
                                '${navItems[_currentIndex].label} Workspace',
                                style: const TextStyle(
                                  fontSize: 18,
                                  fontWeight: FontWeight.bold,
                                  color: AppColors.onBackground,
                                ),
                              ),
                              const SizedBox(height: 8),
                              if (_currentIndex == 0) ...[
                                const Text(
                                  'Ready for home care shift declarations.\nDeclare your available shift windows to accept patient requests.',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(
                                    fontSize: 13,
                                    color: AppColors.onSurfaceVariant,
                                    height: 1.5,
                                  ),
                                ),
                                const SizedBox(height: 20),
                                Wrap(
                                  spacing: 12,
                                  runSpacing: 12,
                                  alignment: WrapAlignment.center,
                                  children: [
                                    ElevatedButton.icon(
                                      style: ElevatedButton.styleFrom(
                                        backgroundColor: AppColors.primary,
                                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                      ),
                                      icon: const Icon(Icons.calendar_today, color: Colors.white, size: 18),
                                      label: const Text(
                                        'Availability',
                                        style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                                      ),
                                      onPressed: () {
                                        Navigator.of(context).push(
                                          MaterialPageRoute(builder: (_) => const StaffAvailabilityScreen()),
                                        );
                                      },
                                    ),
                                    ElevatedButton.icon(
                                      style: ElevatedButton.styleFrom(
                                        backgroundColor: AppColors.secondary,
                                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                      ),
                                      icon: const Icon(Icons.assignment, color: Colors.white, size: 18),
                                      label: const Text(
                                        'My Assignments',
                                        style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                                      ),
                                      onPressed: () {
                                        Navigator.of(context).push(
                                          MaterialPageRoute(builder: (_) => const StaffAssignmentsScreen()),
                                        );
                                      },
                                    ),
                                  ],
                                ),
                              ] else if (navItems[_currentIndex].label.toLowerCase().contains('task')) ...[
                                const Text(
                                  'Home Care Shift Care Tasks\nSelect an assignment to track, execute, or complete shift checklist items.',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(
                                    fontSize: 13,
                                    color: AppColors.onSurfaceVariant,
                                    height: 1.5,
                                  ),
                                ),
                                const SizedBox(height: 16),
                                ElevatedButton.icon(
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: AppColors.primary,
                                    foregroundColor: Colors.white,
                                    padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                                  ),
                                  icon: const Icon(Icons.playlist_add_check, color: Colors.white),
                                  label: const Text(
                                    'Select Assignment for Care Tasks',
                                    style: TextStyle(fontWeight: FontWeight.bold),
                                  ),
                                  onPressed: () {
                                    Navigator.of(context).push(
                                      MaterialPageRoute(builder: (_) => const StaffAssignmentsScreen()),
                                    );
                                  },
                                ),
                              ] else ...[
                                Text(
                                  'Role: ${role.label}\nThis module shell will connect to verified clinical tasks, vitals, and shift orders in future phases.\nNo live medical records or shifts are active in this foundation step.',
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(
                                    fontSize: 13,
                                    color: AppColors.onSurfaceVariant,
                                    height: 1.5,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
              ),
            ],
          ),
        ),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _currentIndex,
        onDestinationSelected: (index) => setState(() => _currentIndex = index),
        backgroundColor: Colors.white,
        elevation: 2,
        indicatorColor: _getRoleBadgeColor(role).withOpacity(0.15),
        destinations: navItems.map((item) {
          return NavigationDestination(
            icon: Icon(item.icon),
            selectedIcon: Icon(item.selectedIcon, color: _getRoleBadgeColor(role)),
            label: item.label,
          );
        }).toList(),
      ),
    );
  }
}
