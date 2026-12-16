import unittest
from unittest import mock

from app import chief


class HandBackTest(unittest.TestCase):
    """A chat message while the Chief's browser waits for the owner to sign in answers that wait."""

    def test_message_answers_a_sign_in_hand_over(self):
        with mock.patch.object(chief.bot_browser, "ask", return_value={"id": "a1", "kind": "take_over"}), \
                mock.patch.object(chief.bot_browser, "answer", return_value=True) as answer:
            self.assertTrue(chief._hand_back("I signed in"))
        answer.assert_called_once_with(chief.ID, chief.ID, "a1", "done", "I signed in")

    def test_approval_needs_its_button(self):
        with mock.patch.object(chief.bot_browser, "ask", return_value={"id": "a2", "kind": "approve"}), \
                mock.patch.object(chief.bot_browser, "answer") as answer:
            self.assertFalse(chief._hand_back("yes"))
        answer.assert_not_called()

    def test_nothing_waiting(self):
        with mock.patch.object(chief.bot_browser, "ask", return_value=None), \
                mock.patch.object(chief.bot_browser, "answer") as answer:
            self.assertFalse(chief._hand_back("hello"))
        answer.assert_not_called()


if __name__ == "__main__":
    unittest.main()
