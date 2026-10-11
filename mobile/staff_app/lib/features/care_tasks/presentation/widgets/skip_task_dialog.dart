import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';

class SkipTaskDialog extends StatefulWidget {
  final String taskTitle;

  const SkipTaskDialog({
    super.key,
    required this.taskTitle,
  });

  static Future<String?> show(BuildContext context, {required String taskTitle}) {
    return showDialog<String>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => SkipTaskDialog(taskTitle: taskTitle),
    );
  }

  @override
  State<SkipTaskDialog> createState() => _SkipTaskDialogState();
}

class _SkipTaskDialogState extends State<SkipTaskDialog> {
  final _formKey = GlobalKey<FormState>();
  final _reasonController = TextEditingController();

  @override
  void dispose() {
    _reasonController.dispose();
    super.dispose();
  }

  void _submit() {
    if (_formKey.currentState?.validate() ?? false) {
      Navigator.of(context).pop(_reasonController.text.trim());
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      title: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: AppColors.warning.withOpacity(0.12),
              shape: BoxShape.circle,
            ),
            child: const Icon(Icons.skip_next, color: AppColors.warning),
          ),
          const SizedBox(width: 12),
          const Expanded(
            child: Text(
              'Skip Care Task',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
            ),
          ),
        ],
      ),
      content: SingleChildScrollView(
        child: Form(
          key: _formKey,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Task: "${widget.taskTitle}"',
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: AppColors.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: 12),
              const Text(
                'Please provide a justification for skipping this task:',
                style: TextStyle(fontSize: 13, color: AppColors.onBackground),
              ),
              const SizedBox(height: 8),
              TextFormField(
                controller: _reasonController,
                maxLines: 3,
                maxLength: 300,
                decoration: InputDecoration(
                  hintText: 'e.g. Patient was sleeping, will perform later...',
                  hintStyle: const TextStyle(fontSize: 13, color: Colors.grey),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: const BorderSide(color: AppColors.outline),
                  ),
                  focusedBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: const BorderSide(color: AppColors.primary, width: 2),
                  ),
                  filled: true,
                  fillColor: AppColors.surfaceVariant,
                ),
                validator: (val) {
                  final text = val?.trim() ?? '';
                  if (text.isEmpty) {
                    return 'Reason cannot be empty. (कारण लिखना अनिवार्य है)';
                  }
                  if (text.length < 3) {
                    return 'Reason must be at least 3 characters. (कम से कम 3 अक्षर)';
                  }
                  if (text.length > 300) {
                    return 'Reason cannot exceed 300 characters.';
                  }
                  return null;
                },
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(null),
          child: const Text('Cancel (रद्द करें)'),
        ),
        ElevatedButton(
          style: ElevatedButton.styleFrom(
            backgroundColor: AppColors.warning,
            foregroundColor: Colors.white,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
          ),
          onPressed: _submit,
          child: const Text('Confirm Skip (छोड़ें)'),
        ),
      ],
    );
  }
}
