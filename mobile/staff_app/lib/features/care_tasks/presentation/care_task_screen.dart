import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/theme/app_colors.dart';
import '../domain/care_task.dart';
import 'care_task_notifier.dart';
import 'care_task_state.dart';
import 'widgets/care_task_card.dart';
import 'widgets/complete_task_dialog.dart';
import 'widgets/skip_task_dialog.dart';

class CareTaskScreen extends ConsumerStatefulWidget {
  final String assignmentId;

  const CareTaskScreen({
    super.key,
    required this.assignmentId,
  });

  @override
  ConsumerState<CareTaskScreen> createState() => _CareTaskScreenState();
}

class _CareTaskScreenState extends ConsumerState<CareTaskScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref.read(careTaskNotifierProvider(widget.assignmentId).notifier)
          .loadTasks(widget.assignmentId);
    });
  }

  void _handleStartTask(CareTask task) async {
    final notifier = ref.read(careTaskNotifierProvider(widget.assignmentId).notifier);
    await notifier.startTask(
      assignmentId: widget.assignmentId,
      taskId: task.id,
    );
  }

  void _handleCompleteTask(CareTask task) async {
    final notes = await CompleteTaskDialog.show(context, taskTitle: task.title);
    if (notes == null) return; // user cancelled

    if (!mounted) return;
    final notifier = ref.read(careTaskNotifierProvider(widget.assignmentId).notifier);
    await notifier.completeTask(
      assignmentId: widget.assignmentId,
      taskId: task.id,
      completionNotes: notes,
    );
  }

  void _handleSkipTask(CareTask task) async {
    final reason = await SkipTaskDialog.show(context, taskTitle: task.title);
    if (reason == null) return; // user cancelled

    if (!mounted) return;
    final notifier = ref.read(careTaskNotifierProvider(widget.assignmentId).notifier);
    await notifier.skipTask(
      assignmentId: widget.assignmentId,
      taskId: task.id,
      skippedReason: reason,
    );
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(careTaskNotifierProvider(widget.assignmentId));
    final notifier = ref.read(careTaskNotifierProvider(widget.assignmentId).notifier);

    // Listen to messages
    ref.listen(careTaskNotifierProvider(widget.assignmentId), (previous, next) {
      if (next.errorMessage != null && next.errorMessage != previous?.errorMessage) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(next.errorMessage!),
            backgroundColor: AppColors.error,
            behavior: SnackBarBehavior.floating,
          ),
        );
        notifier.clearMessages();
      } else if (next.successMessage != null && next.successMessage != previous?.successMessage) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(next.successMessage!),
            backgroundColor: AppColors.success,
            behavior: SnackBarBehavior.floating,
          ),
        );
        notifier.clearMessages();
      }
    });

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text(
          'Care Tasks (कार्य सूची)',
          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18),
        ),
        backgroundColor: Colors.white,
        foregroundColor: AppColors.onBackground,
        elevation: 0.5,
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            tooltip: 'Refresh tasks',
            onPressed: state.isLoading || state.isMutating
                ? null
                : () => notifier.loadTasks(widget.assignmentId, isRefresh: true),
          ),
        ],
      ),
      body: state.isLoading && !state.hasData
          ? const Center(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  CircularProgressIndicator(color: AppColors.primary),
                  SizedBox(height: 16),
                  Text(
                    'Loading shift care tasks...',
                    style: TextStyle(color: AppColors.onSurfaceVariant),
                  ),
                ],
              ),
            )
          : RefreshIndicator(
              color: AppColors.primary,
              onRefresh: () => notifier.loadTasks(widget.assignmentId, isRefresh: true),
              child: CustomScrollView(
                slivers: [
                  // Header Card with Booking Ref and Progress
                  SliverToBoxAdapter(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                      child: _buildHeaderCard(state),
                    ),
                  ),

                  // Filter Chips Row
                  if (state.hasTasks)
                    SliverToBoxAdapter(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                        child: _buildFilterChips(state, notifier),
                      ),
                    ),

                  // Task List
                  if (!state.hasTasks)
                    SliverFillRemaining(
                      hasScrollBody: false,
                      child: _buildEmptyState(state, notifier),
                    )
                  else if (state.filteredTasks.isEmpty)
                    SliverFillRemaining(
                      hasScrollBody: false,
                      child: Center(
                        child: Padding(
                          padding: const EdgeInsets.all(24.0),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Icon(Icons.filter_list_off, size: 48, color: Colors.grey.shade400),
                              const SizedBox(height: 12),
                              const Text(
                                'No tasks match the selected filter.',
                                style: TextStyle(color: AppColors.onSurfaceVariant, fontSize: 14),
                              ),
                              const SizedBox(height: 8),
                              TextButton(
                                onPressed: () => notifier.setFilter(null),
                                child: const Text('Clear filter (सभी देखें)'),
                              ),
                            ],
                          ),
                        ),
                      ),
                    )
                  else
                    SliverPadding(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
                      sliver: SliverList(
                        delegate: SliverChildBuilderDelegate(
                          (context, index) {
                            final task = state.filteredTasks[index];
                            final isThisTaskMutating =
                                state.isMutating && state.mutatingTaskId == task.id;

                            return CareTaskCard(
                              task: task,
                              isMutating: isThisTaskMutating,
                              onStart: () => _handleStartTask(task),
                              onComplete: () => _handleCompleteTask(task),
                              onSkip: () => _handleSkipTask(task),
                            );
                          },
                          childCount: state.filteredTasks.length,
                        ),
                      ),
                    ),
                ],
              ),
            ),
    );
  }

  Widget _buildHeaderCard(CareTaskState state) {
    final summary = state.data?.summary ?? const CareTaskSummary();
    final bookingRef = state.data?.bookingReference ?? 'Home Care Shift';

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.outlineVariant),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withOpacity(0.03),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: AppColors.primaryContainer,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(Icons.assignment, color: AppColors.primary, size: 20),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      bookingRef,
                      style: const TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.bold,
                        color: AppColors.onBackground,
                      ),
                    ),
                    const SizedBox(height: 2),
                    const Text(
                      'Shift Care Plan & Checklist',
                      style: TextStyle(fontSize: 12, color: AppColors.onSurfaceVariant),
                    ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(
                  color: AppColors.primary.withOpacity(0.1),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Text(
                  '${summary.completionPercentage}% Done',
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.bold,
                    color: AppColors.primary,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),

          // Progress Bar
          ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: LinearProgressIndicator(
              value: summary.total > 0 ? (summary.completionPercentage / 100.0) : 0.0,
              minHeight: 8,
              backgroundColor: Colors.grey.shade200,
              valueColor: const AlwaysStoppedAnimation<Color>(AppColors.primary),
            ),
          ),
          const SizedBox(height: 14),

          // Stats Counters
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceAround,
            children: [
              _buildStatColumn('Total', summary.total.toString(), AppColors.onBackground),
              _buildStatColumn('Pending', summary.pending.toString(), const Color(0xFF64748B)),
              _buildStatColumn('In Progress', summary.inProgress.toString(), AppColors.warning),
              _buildStatColumn('Completed', summary.completed.toString(), AppColors.success),
              _buildStatColumn('Skipped', summary.skipped.toString(), const Color(0xFF94A3B8)),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildStatColumn(String label, String count, Color color) {
    return Column(
      children: [
        Text(
          count,
          style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: color),
        ),
        const SizedBox(height: 2),
        Text(
          label,
          style: const TextStyle(fontSize: 11, color: AppColors.onSurfaceVariant),
        ),
      ],
    );
  }

  Widget _buildFilterChips(CareTaskState state, CareTaskNotifier notifier) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          FilterChip(
            label: const Text('All Tasks (सभी)'),
            selected: state.filterStatus == null,
            onSelected: (_) => notifier.setFilter(null),
            selectedColor: AppColors.primaryContainer,
            labelStyle: TextStyle(
              fontSize: 12,
              fontWeight: state.filterStatus == null ? FontWeight.bold : FontWeight.normal,
              color: state.filterStatus == null ? AppColors.primary : AppColors.onSurfaceVariant,
            ),
          ),
          const SizedBox(width: 8),
          FilterChip(
            label: const Text('Pending (लंबित)'),
            selected: state.filterStatus == CareTaskStatus.pending,
            onSelected: (_) => notifier.setFilter(CareTaskStatus.pending),
            selectedColor: CareTaskStatus.pending.backgroundColor,
            labelStyle: TextStyle(
              fontSize: 12,
              fontWeight: state.filterStatus == CareTaskStatus.pending ? FontWeight.bold : FontWeight.normal,
              color: CareTaskStatus.pending.color,
            ),
          ),
          const SizedBox(width: 8),
          FilterChip(
            label: const Text('In Progress (प्रगति पर)'),
            selected: state.filterStatus == CareTaskStatus.inProgress,
            onSelected: (_) => notifier.setFilter(CareTaskStatus.inProgress),
            selectedColor: CareTaskStatus.inProgress.backgroundColor,
            labelStyle: TextStyle(
              fontSize: 12,
              fontWeight: state.filterStatus == CareTaskStatus.inProgress ? FontWeight.bold : FontWeight.normal,
              color: CareTaskStatus.inProgress.color,
            ),
          ),
          const SizedBox(width: 8),
          FilterChip(
            label: const Text('Completed (पूर्ण)'),
            selected: state.filterStatus == CareTaskStatus.completed,
            onSelected: (_) => notifier.setFilter(CareTaskStatus.completed),
            selectedColor: CareTaskStatus.completed.backgroundColor,
            labelStyle: TextStyle(
              fontSize: 12,
              fontWeight: state.filterStatus == CareTaskStatus.completed ? FontWeight.bold : FontWeight.normal,
              color: CareTaskStatus.completed.color,
            ),
          ),
          const SizedBox(width: 8),
          FilterChip(
            label: const Text('Skipped (छोड़े गए)'),
            selected: state.filterStatus == CareTaskStatus.skipped,
            onSelected: (_) => notifier.setFilter(CareTaskStatus.skipped),
            selectedColor: CareTaskStatus.skipped.backgroundColor,
            labelStyle: TextStyle(
              fontSize: 12,
              fontWeight: state.filterStatus == CareTaskStatus.skipped ? FontWeight.bold : FontWeight.normal,
              color: CareTaskStatus.skipped.color,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildEmptyState(CareTaskState state, CareTaskNotifier notifier) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32.0),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: AppColors.primaryContainer.withOpacity(0.5),
                shape: BoxShape.circle,
              ),
              child: const Icon(Icons.playlist_add_check, size: 54, color: AppColors.primary),
            ),
            const SizedBox(height: 16),
            const Text(
              'No Care Tasks Initialized',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold, color: AppColors.onBackground),
            ),
            const SizedBox(height: 8),
            const Text(
              'Standard shift care tasks have not been seeded for this booking yet.\nTap below to load the standard checklist.',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 13, color: AppColors.onSurfaceVariant, height: 1.4),
            ),
            const SizedBox(height: 24),
            ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: AppColors.primary,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              icon: state.isMutating
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                    )
                  : const Icon(Icons.playlist_add),
              label: Text(state.isMutating ? 'Initializing...' : 'Initialize Tasks (कार्य सूची लोड करें)'),
              onPressed: state.isMutating
                  ? null
                  : () => notifier.initializeDefaultTasks(widget.assignmentId),
            ),
          ],
        ),
      ),
    );
  }
}
