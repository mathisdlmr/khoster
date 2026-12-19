/*
Copyright 2026.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

package controller

import (
	"errors"
	"testing"

	appsv1 "k8s.io/api/apps/v1"
	corev1 "k8s.io/api/core/v1"
	"k8s.io/apimachinery/pkg/api/meta"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/utils/ptr"

	khosterv1alpha1 "github.com/mathisdlmr/khoster/apps/operator/api/v1alpha1"
)

func deployment(observedGen int64, total, available int32, conds ...appsv1.DeploymentCondition) *appsv1.Deployment {
	return &appsv1.Deployment{
		ObjectMeta: metav1.ObjectMeta{Generation: 2},
		Spec: appsv1.DeploymentSpec{
			Replicas: ptr.To[int32](1),
			Template: corev1.PodTemplateSpec{Spec: corev1.PodSpec{Containers: []corev1.Container{{Image: "img@sha256:new"}}}},
		},
		Status: appsv1.DeploymentStatus{
			ObservedGeneration: observedGen, Replicas: total, UpdatedReplicas: 1,
			AvailableReplicas: available, ReadyReplicas: available, Conditions: conds,
		},
	}
}

func TestComputeAppStatus(t *testing.T) {
	app := &khosterv1alpha1.App{
		ObjectMeta: metav1.ObjectMeta{Name: "portfolio", Namespace: "tenant-alice", Generation: 4},
		Spec:       khosterv1alpha1.AppSpec{Hostname: "portfolio-alice.mdlmr.fr"},
		Status:     khosterv1alpha1.AppStatus{ObservedImage: "img@sha256:old"},
	}
	deadline := appsv1.DeploymentCondition{Type: appsv1.DeploymentProgressing, Reason: "ProgressDeadlineExceeded"}

	cases := []struct {
		name        string
		deploy      *appsv1.Deployment
		err         error
		ready       metav1.ConditionStatus
		reason      string
		progressing metav1.ConditionStatus
		image       string
	}{
		{"rollout complete", deployment(2, 1, 1), nil,
			metav1.ConditionTrue, "DeploymentAvailable", metav1.ConditionFalse, "img@sha256:new"},
		{"controller has not seen the new spec", deployment(1, 1, 1), nil,
			metav1.ConditionFalse, "RollingOut", metav1.ConditionTrue, "img@sha256:old"},
		{"old pod still running next to the new one", deployment(2, 2, 1), nil,
			metav1.ConditionFalse, "RollingOut", metav1.ConditionTrue, "img@sha256:old"},
		{"new pod not available yet", deployment(2, 1, 0), nil,
			metav1.ConditionFalse, "RollingOut", metav1.ConditionTrue, "img@sha256:old"},
		{"progress deadline exceeded", deployment(2, 1, 0, deadline), nil,
			metav1.ConditionFalse, "RolloutFailed", metav1.ConditionFalse, "img@sha256:old"},
		{"object owned by someone else", nil, errNotManaged,
			metav1.ConditionFalse, "Conflict", metav1.ConditionFalse, "img@sha256:old"},
		{"wrong namespace", nil, errInvalidNamespace,
			metav1.ConditionFalse, "InvalidNamespace", metav1.ConditionFalse, "img@sha256:old"},
		{"api error", nil, errors.New("boom"),
			metav1.ConditionFalse, "ReconcileError", metav1.ConditionFalse, "img@sha256:old"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			st := computeAppStatus(app, tc.deploy, tc.err)
			ready := meta.FindStatusCondition(st.Conditions, ConditionReady)
			progressing := meta.FindStatusCondition(st.Conditions, ConditionProgressing)
			if ready.Status != tc.ready || ready.Reason != tc.reason {
				t.Errorf("Ready = %s/%s, want %s/%s", ready.Status, ready.Reason, tc.ready, tc.reason)
			}
			if progressing.Status != tc.progressing {
				t.Errorf("Progressing = %s, want %s", progressing.Status, tc.progressing)
			}
			if st.ObservedImage != tc.image {
				t.Errorf("observedImage = %q, want %q", st.ObservedImage, tc.image)
			}
			if st.ObservedGeneration != 4 || st.URL != "https://portfolio-alice.mdlmr.fr" {
				t.Errorf("observedGeneration/url = %d %q", st.ObservedGeneration, st.URL)
			}
		})
	}
}
